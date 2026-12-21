from __future__ import annotations

import hashlib
import os
import platform
import socket
import threading
import time
from pathlib import Path
from typing import Any, NoReturn

from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server
from ruach_host_control_service import (
    HostControlOperation,
    HostControlResponseStatus,
    HostRuntimeState,
    RuntimeManifest,
    SafetyLeaseEnvelope,
    SafetyReconciliationEnvelope,
)

from . import CAPABILITY_STATUS
from .artifact_download import download_artifact
from .command_poller import (
    CommandExpiredError,
    CommandReplayError,
    CommandSignatureError,
    CommandVerifier,
)
from .config import AgentSettings
from .demo_attestation import sign_demo_attestation
from .directory_manager import DeploymentDirectoryManager
from .heartbeat import ApiClient, HeartbeatSender
from .host_control import HostControlCoordinator
from .mt5_adapter import FakeMt5Adapter, Mt5Adapter, mt5_snapshot_to_api
from .provisioning import OPERATION_FAILED, InstallResult, ProvisioningOrchestrator
from .state_manager import CompletedCommandStore, DeploymentStateStore, LocalLogStore


def _resolve_mt5_path(settings: AgentSettings) -> str | None:
    if settings.mt5_install_root:
        configured = settings.mt5_install_root
        if os.path.isdir(configured):
            configured = os.path.join(configured, "terminal64.exe")
        return configured
    if platform.system() == "Windows":
        candidates = [
            os.path.join(os.environ.get("PROGRAMFILES", "C:\\Program Files"), "MetaTrader 5"),
            os.path.join(
                os.environ.get("PROGRAMFILES", "C:\\Program Files"),
                "MetaTrader 5 Terminal",
            ),
            os.path.join(
                os.environ.get("PROGRAMFILES(X86)", "C:\\Program Files (x86)"), "MetaTrader 5"
            ),
        ]
        for candidate in candidates:
            term_path = os.path.join(candidate, "terminal64.exe")
            if os.path.isfile(term_path):
                return candidate
    return None


def _load_api_token(settings: AgentSettings) -> str:
    identity_path = settings.machine_identity_path
    if os.path.isfile(identity_path):
        with open(identity_path) as f:
            content = f.read().strip()
            if len(content.encode("utf-8")) >= 32:
                return content
    fallback = os.environ.get("AGENT_API_TOKEN", "")
    if len(fallback.encode("utf-8")) >= 32:
        return fallback
    raise RuntimeError(
        f"No valid API token found at {identity_path} and AGENT_API_TOKEN is not configured"
    )


def _load_command_signing_key() -> str:
    signing_key = os.environ.get("COMMAND_SIGNING_KEY", "")
    if len(signing_key.encode("utf-8")) < 32:
        raise RuntimeError("COMMAND_SIGNING_KEY must contain at least 32 UTF-8 bytes")
    return signing_key


def _load_telemetry_signing_key() -> str:
    signing_key = os.environ.get("TELEMETRY_SIGNING_KEY", "")
    if len(signing_key.encode("utf-8")) < 32:
        raise RuntimeError("TELEMETRY_SIGNING_KEY must contain at least 32 UTF-8 bytes")
    return signing_key


def _load_demo_assigned_attestation_signing_key() -> str:
    signing_key = os.environ.get("DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY", "")
    if len(signing_key.encode("utf-8")) < 32:
        raise RuntimeError(
            "DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY must contain at least 32 UTF-8 bytes"
        )
    return signing_key


def _load_account_attestation_lookup_key() -> str:
    lookup_key = os.environ.get("ACCOUNT_ATTESTATION_LOOKUP_KEY", "")
    if len(lookup_key.encode("utf-8")) < 32:
        raise RuntimeError("ACCOUNT_ATTESTATION_LOOKUP_KEY must contain at least 32 UTF-8 bytes")
    return lookup_key


def _get_hostname() -> str:
    return socket.gethostname()


def _download_credential_package(
    api: ApiClient,
    deployment_id: str,
    instance_id: str,
) -> dict[str, Any] | None:
    return api.get_credential_package(deployment_id, instance_id)


def _resolve_adapter(settings: AgentSettings) -> Mt5Adapter:
    if os.environ.get("FAKE_MT5_ADAPTER", "").lower() in ("1", "true", "yes"):
        return FakeMt5Adapter()
    if platform.system() != "Windows":
        return FakeMt5Adapter()
    import importlib.util

    if importlib.util.find_spec("MetaTrader5") is not None:
        from .mt5_adapter import Mt5RealAdapter  # type: ignore[import-untyped, attr-defined]

        return Mt5RealAdapter()  # type: ignore[no-any-return]
    return FakeMt5Adapter()


_SNAPSHOT_INTERVAL_SECONDS = 5


def _block_direct_uploaded_ea_start(
    host_control: HostControlCoordinator | None,
) -> NoReturn:
    if host_control is None:
        raise RuntimeError("Uploaded EA launch is blocked because host-control is not configured")
    raise RuntimeError(
        "Uploaded EA launch is blocked until the signed cloud command "
        "carries a trusted runtime manifest and safety epoch"
    )


def _sha256_of_file(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(65_536):
            hasher.update(chunk)
    return hasher.hexdigest()


def _build_runtime_manifest(
    settings: AgentSettings,
    deployment_id: str,
    generation: int,
    install_result: InstallResult,
) -> RuntimeManifest:
    policy_digest = settings.host_control_application_control_policy_sha256
    if not settings.host_control_configured or policy_digest is None:
        raise RuntimeError("Trusted runtime manifest publication is not configured")
    if not install_result.success or install_result.ex5_path is None:
        raise RuntimeError("EA installation did not produce a trusted runtime artifact")

    directory = DeploymentDirectoryManager(settings.deployment_root, deployment_id)
    expert_path = Path(install_result.ex5_path).resolve()
    if expert_path.parent != directory.experts_path.resolve():
        raise RuntimeError("Installed EA path is outside the trusted runtime directory")
    settings_path = (
        Path(install_result.settings_path).resolve()
        if install_result.settings_path is not None
        else None
    )
    if settings_path is not None and settings_path.parent != directory.presets_path.resolve():
        raise RuntimeError("Installed settings path is outside the trusted runtime directory")

    terminal_path = directory.terminal_executable_path
    bootstrap_path = directory.config_path / "bootstrap.ini"
    disabled_path = directory.config_path / "startup.ini"
    active_path = directory.config_path / "startup-active.ini"
    required_paths = [terminal_path, bootstrap_path, disabled_path, active_path, expert_path]
    if settings_path is not None:
        required_paths.append(settings_path)
    if any(not path.is_file() or path.is_symlink() for path in required_paths):
        raise RuntimeError("Trusted runtime files are missing or unsafe")

    return RuntimeManifest.from_mapping(
        {
            "schemaVersion": "RT-HOST-MANIFEST-1",
            "deploymentId": deployment_id,
            "generation": generation,
            "brokerEnvironment": "DERIV_DEMO",
            "terminalSha256": _sha256_of_file(terminal_path),
            "bootstrapConfigSha256": _sha256_of_file(bootstrap_path),
            "disabledConfigSha256": _sha256_of_file(disabled_path),
            "activeConfigSha256": _sha256_of_file(active_path),
            "expert": {
                "fileName": expert_path.name,
                "sha256": _sha256_of_file(expert_path),
            },
            "settings": (
                {
                    "fileName": settings_path.name,
                    "sha256": _sha256_of_file(settings_path),
                }
                if settings_path is not None
                else None
            ),
            "applicationControlPolicySha256": policy_digest,
            "dllImportsAllowed": False,
            "sourceCompilationAllowed": False,
        }
    )


class AgentRunner:
    def __init__(self, settings: AgentSettings) -> None:
        self._settings = settings
        self._logger = StructuredLogger(settings.service_name)
        self._stop_event = threading.Event()

        self._hostname = _get_hostname()
        self._agent_id = settings.agent_id or self._hostname
        self._terminal_id: str | None = None
        self._host_id: str | None = None
        self._active_deployment_id: str | None = None
        self._active_runtime_manifest_digest: str | None = None
        self._active_safety_epoch: int | None = None
        self._adapter: Mt5Adapter = _resolve_adapter(settings)

        local_state_path = os.path.join(settings.deployment_root, ".agent_state")
        self._cmd_store = CompletedCommandStore(local_state_path)
        self._deployment_state = DeploymentStateStore(local_state_path)
        self._local_log = LocalLogStore(local_state_path)
        self._host_control: HostControlCoordinator | None = None
        if settings.host_control_configured:
            host_id = settings.host_control_host_id
            authentication_key = settings.host_control_authentication_key
            assert host_id is not None
            assert authentication_key is not None
            self._host_control = HostControlCoordinator(
                host_id,
                authentication_key,
                local_state_path,
            )

        self._machine_token: str = ""
        self._command_signing_key: str = ""
        self._telemetry_signing_key: str = ""
        self._demo_attestation_signing_key: str = ""
        self._account_attestation_lookup_key: str = ""

        self._api: ApiClient | None = None
        self._heartbeat_sender: HeartbeatSender | None = None

        self._provisioning = self._build_provisioning()

    def _build_provisioning(self) -> ProvisioningOrchestrator:
        def create_dir() -> None:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            dm.create_isolated_directory()

        def place_ex5(source: str, sha256: str) -> str:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            return dm.place_ex5_file(source, sha256)

        def place_settings(source: str, sha256: str) -> str:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            return dm.place_settings_file(source, sha256)

        def stage_terminal() -> str:
            source_path = _resolve_mt5_path(self._settings)
            if source_path is None:
                raise RuntimeError("An approved MT5 installation was not found")
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            return dm.stage_terminal_install(source_path)

        def write_config(config: dict[str, Any]) -> str:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            disabled_config = dm.write_startup_config(config)
            active_config = dm.write_active_startup_config()
            self._adapter.configure_runtime(
                str(dm.base_path),
                str(dm.terminal_executable_path),
                disabled_config,
                active_config,
            )
            return disabled_config

        def verify_dir() -> bool:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            return dm.verify_deployment_directory()

        def clean_up() -> None:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            dm.clean_up()

        def quarantine(allowed: set[str]) -> list[str]:
            dm = DeploymentDirectoryManager(
                self._settings.deployment_root,
                self._active_deployment_id or "unknown",
            )
            return dm.quarantine_unexpected_files(allowed)

        def adapter_init(mt5_path: str | None = None) -> None:
            if mt5_path is not None:
                dm = DeploymentDirectoryManager(
                    self._settings.deployment_root,
                    self._active_deployment_id or "unknown",
                )
                bootstrap_config = dm.write_bootstrap_config()
                self._adapter.configure_runtime(
                    str(dm.base_path),
                    mt5_path,
                    bootstrap_config,
                    None,
                )
            self._adapter.initialize(mt5_path)

        def adapter_login(account: int, password: str, server: str) -> None:
            self._adapter.login(account, password, server)

        def adapter_start() -> None:
            if self._host_control is None:
                _block_direct_uploaded_ea_start(None)
            deployment_id = self._active_deployment_id
            manifest_digest = self._active_runtime_manifest_digest
            safety_epoch = self._active_safety_epoch
            if deployment_id is None or manifest_digest is None or safety_epoch is None:
                raise RuntimeError("Uploaded EA launch is missing its signed runtime binding")
            response = self._host_control.execute(
                deployment_id,
                HostControlOperation.START_TERMINAL,
                manifest_digest=manifest_digest,
                safety_epoch=safety_epoch,
            )
            if (
                response.status is not HostControlResponseStatus.COMPLETED
                or response.runtime_state is not HostRuntimeState.RUNNING
            ):
                raise RuntimeError(f"Host-control rejected EA activation: {response.reason_code}")

        def adapter_stop() -> None:
            self._adapter.stop_ea()

        def adapter_restart() -> None:
            self._adapter.shutdown()
            time.sleep(1)
            self._adapter.initialize()

        def adapter_snapshot() -> Any:
            return self._adapter.take_snapshot()

        def adapter_close_pos(ticket: int) -> None:
            self._adapter.close_position(ticket)

        def adapter_close_all() -> None:
            self._adapter.close_all_positions()

        def adapter_cancel_all_orders() -> None:
            self._adapter.cancel_all_orders()

        def adapter_shutdown() -> None:
            self._adapter.shutdown()

        def adapter_status() -> Any:
            return self._adapter.get_connection_status()

        def download(url: str) -> str:
            tmp = os.path.join(self._settings.deployment_root, ".tmp")
            return download_artifact(url, tmp)

        def download_cred(deployment_id: str) -> dict[str, Any] | None:
            if self._api is None or self._terminal_id is None:
                return None
            return _download_credential_package(self._api, deployment_id, self._terminal_id)

        def download_url(storage_key: str) -> str | None:
            if self._api is None or self._active_deployment_id is None or self._terminal_id is None:
                return None
            return self._api.get_download_url(
                storage_key,
                self._active_deployment_id,
                self._terminal_id,
            )

        return ProvisioningOrchestrator(
            create_directory=create_dir,
            place_ex5=place_ex5,
            place_settings=place_settings,
            write_config=write_config,
            verify_directory=verify_dir,
            clean_up=clean_up,
            quarantine_unexpected=quarantine,
            adapter_initialize=adapter_init,
            adapter_login=adapter_login,
            adapter_start=adapter_start,
            adapter_stop=adapter_stop,
            adapter_restart=adapter_restart,
            adapter_get_snapshot=adapter_snapshot,
            adapter_close_position=adapter_close_pos,
            adapter_close_all=adapter_close_all,
            adapter_get_status=adapter_status,
            download_file=download,
            download_credential_package=download_cred,
            download_url=download_url,
            stage_terminal=stage_terminal,
            adapter_cancel_all_orders=adapter_cancel_all_orders,
            adapter_shutdown=adapter_shutdown,
        )

    def _register_host(self) -> str | None:
        if self._api is None:
            return None
        try:
            result = self._api.register_host(self._hostname, CAPABILITY_STATUS)
            host_value = result.get("host")
            host: dict[str, Any] = host_value if isinstance(host_value, dict) else {}
            terminal_id = result.get("instanceId") or result.get("terminalId")
            host_id = host.get("id") or result.get("hostId")
            if terminal_id:
                self._terminal_id = terminal_id
                self._host_id = host_id
                self._logger.info("host_registered", {"terminalId": terminal_id, "hostId": host_id})
            return terminal_id
        except RuntimeError as exc:
            self._logger.error("host_registration_failed", {"error": str(exc)})
            return None

    def _poll_and_execute(self) -> None:
        if self._api is None or self._terminal_id is None:
            return

        try:
            if self._host_id:
                claim_result = self._api.claim_command(self._host_id, self._terminal_id)
                command = claim_result.command
            else:
                poll_result = self._api.poll_commands(
                    self._terminal_id,
                    self._active_deployment_id,
                )
                command = poll_result.command
        except RuntimeError as exc:
            self._logger.warn("command_poll_failed", {"error": str(exc)})
            return

        if command is None:
            return

        raw = command
        correlation_id = None

        try:
            verifier = CommandVerifier(self._command_signing_key)
            cmd = verifier.verify(raw)

            if cmd.terminal_id != self._terminal_id:
                raise RuntimeError(f"Command bound to terminal {cmd.terminal_id}")

            if self._cmd_store.contains(cmd.command_id):
                self._logger.warn(
                    "command_replay_prevented",
                    {
                        "commandId": cmd.command_id,
                        "correlationId": correlation_id,
                    },
                )
                return

            if not self._deployment_state.advance_command_epochs(
                cmd.deployment_id,
                cmd.control_plane_epoch,
                cmd.safety_epoch,
            ):
                raise CommandExpiredError(
                    f"Command {cmd.command_id} has a stale control or safety epoch"
                )

            self._active_deployment_id = cmd.deployment_id

            self._api.report_result(
                cmd.command_id,
                "executing",
            )

            output = self._execute_command(cmd)

            api_status = (
                "failed"
                if output.status == OPERATION_FAILED or output.error_message is not None
                else "completed"
            )
            result_output: dict[str, object] = {
                "operationStatus": output.status,
                **(output.output or {}),
            }
            self._api.report_result(
                cmd.command_id,
                api_status,
                result_output,
                output.error_message,
            )

            self._cmd_store.record(cmd.command_id)
            self._local_log.append(f"{cmd.command_id}|{cmd.command_type}|{output.status}")

            self._logger.info(
                "command_completed",
                {
                    "commandId": cmd.command_id,
                    "commandType": cmd.command_type,
                    "status": output.status,
                    "correlationId": correlation_id,
                },
            )

        except CommandSignatureError as exc:
            self._logger.error(
                "command_signature_invalid",
                {
                    "error": str(exc),
                    "correlationId": correlation_id,
                },
            )
        except CommandExpiredError as exc:
            self._logger.warn(
                "command_expired",
                {
                    "error": str(exc),
                    "correlationId": correlation_id,
                },
            )
            if self._api and raw.get("command_id"):
                self._api.report_result(
                    raw["command_id"],
                    "expired",
                    error_message=str(exc),
                )
        except CommandReplayError as exc:
            self._logger.warn(
                "command_replay",
                {
                    "error": str(exc),
                    "correlationId": correlation_id,
                },
            )
        except Exception as exc:
            self._logger.error(
                "command_execution_failed",
                {
                    "error": str(exc),
                    "correlationId": correlation_id,
                },
            )
            if self._api and raw.get("command_id"):
                self._api.report_result(
                    raw["command_id"],
                    "failed",
                    error_message=str(exc),
                )

    def _execute_command(self, cmd: Any) -> Any:
        from .provisioning import CommandOutput

        cmd_type = cmd.command_type
        payload = cmd.payload

        if cmd_type == "PROVISION":
            result: Any = self._provisioning.provision(cmd.deployment_id, payload)
            return CommandOutput(
                status=result.status,
                output=result.details,
                error_message=None if result.success else str(result.details),
            )
        elif cmd_type == "INSTALL_EA":
            result = self._provisioning.install_ea(cmd.deployment_id, payload)
            if not result.success:
                return CommandOutput(
                    status=result.status,
                    output=None,
                    error_message="EA installation failed",
                )
            if self._host_control is None:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="Trusted runtime manifest publication is not configured",
                )
            try:
                generation = self._deployment_state.reserve_runtime_manifest_generation(
                    cmd.deployment_id
                )
                manifest = _build_runtime_manifest(
                    self._settings,
                    cmd.deployment_id,
                    generation,
                    result,
                )
                self._deployment_state.record_runtime_manifest_candidate(
                    cmd.deployment_id,
                    generation,
                    manifest.digest,
                )
                publication = self._host_control.publish_manifest(
                    manifest,
                    safety_epoch=cmd.safety_epoch,
                )
                if (
                    publication.status is not HostControlResponseStatus.COMPLETED
                    or publication.runtime_state is not HostRuntimeState.STOPPED
                    or publication.reason_code != "RUNTIME_MANIFEST_PUBLISHED"
                ):
                    raise RuntimeError("Host-control rejected runtime manifest publication")
                self._deployment_state.commit_runtime_manifest(
                    cmd.deployment_id,
                    generation,
                    manifest.digest,
                )
            except Exception:
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="Trusted runtime manifest publication failed",
                )
            return CommandOutput(
                status=result.status,
                output={
                    "runtimeManifestDigest": manifest.digest,
                    "runtimeManifestGeneration": manifest.generation,
                    "eaSha256": manifest.expert.sha256,
                    "settingsSha256": (
                        manifest.settings.sha256 if manifest.settings is not None else None
                    ),
                    "dllImportsAllowed": False,
                    "automatedTradingEnabled": False,
                },
                error_message=None,
            )
        elif cmd_type == "START_EA":
            manifest_generation = payload.get("runtimeManifestGeneration")
            if (
                cmd.manifest_digest is None
                or isinstance(manifest_generation, bool)
                or not isinstance(manifest_generation, int)
                or manifest_generation < 1
            ):
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="START_EA is missing its trusted runtime manifest binding",
                )
            try:
                local_binding = self._deployment_state.runtime_manifest_binding(cmd.deployment_id)
            except ValueError:
                local_binding = None
            if local_binding != (cmd.manifest_digest, manifest_generation):
                return CommandOutput(
                    status=OPERATION_FAILED,
                    output=None,
                    error_message="START_EA runtime manifest binding does not match local state",
                )
            self._active_runtime_manifest_digest = cmd.manifest_digest
            self._active_safety_epoch = cmd.safety_epoch
            try:
                return self._provisioning.start_ea(cmd.deployment_id, payload)
            finally:
                self._active_runtime_manifest_digest = None
                self._active_safety_epoch = None
        elif cmd_type == "STOP_EA":
            return self._provisioning.stop_ea(cmd.deployment_id)
        elif cmd_type == "RESTART_TERMINAL":
            return self._provisioning.restart_terminal()
        elif cmd_type == "COLLECT_SNAPSHOT":
            return self._provisioning.collect_snapshot()
        elif cmd_type == "CLOSE_POSITION":
            return self._provisioning.close_position(payload)
        elif cmd_type == "CLOSE_ALL":
            return self._provisioning.close_all(cmd.deployment_id)
        elif cmd_type == "TERMINATE_DEPLOYMENT":
            return self._provisioning.terminate(cmd.deployment_id)
        elif cmd_type == "DISABLE_AUTOMATED_TRADING":
            return self._provisioning.disable_automated_trading(cmd.deployment_id)
        elif cmd_type == "ENABLE_AUTOMATED_TRADING":
            # This terminal can only trade through an attached EA, so there is
            # nothing for this command to switch on. Saying so is the whole
            # result; reporting a success would leave the control plane
            # believing automation is on.
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message=(
                    "Automated trading can only be enabled by START_EA on this terminal"
                ),
            )
        else:
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message=f"Unknown command type: {cmd_type}",
            )

    def _send_heartbeat(self) -> None:
        if self._heartbeat_sender is None or self._adapter is None:
            return
        try:
            status = self._adapter.get_connection_status()
            payload = {
                "connected": status.connected,
                "isDemo": status.is_demo,
                "tradeAllowed": status.trade_allowed,
                "automatedTrading": status.automated_trading_enabled,
            }
            self._heartbeat_sender.send(
                "connected" if status.connected else "disconnected", payload
            )
        except Exception as exc:
            self._logger.error("heartbeat_error", {"error": str(exc)})

    def _send_snapshot(self, sequence: int) -> None:
        if self._api is None or self._active_deployment_id is None or self._terminal_id is None:
            return
        try:
            snapshot = self._adapter.take_snapshot()
            body = mt5_snapshot_to_api(
                snapshot,
                self._active_deployment_id,
                self._terminal_id,
                sequence,
            )
            result = self._api.send_snapshot(
                payload=body,
                telemetry_signing_key=self._telemetry_signing_key,
            )
            self._logger.info(
                "snapshot_sent",
                {"sequence": sequence, "deploymentId": self._active_deployment_id},
            )
            challenge_value = result.get("demoAttestationChallenge")
            if isinstance(challenge_value, dict):
                attestation = sign_demo_attestation(
                    challenge_value,
                    snapshot.connection,
                    self._demo_attestation_signing_key,
                    self._account_attestation_lookup_key,
                )
                attestation_result = self._api.send_demo_attestation(attestation)
                self._logger.info(
                    "assigned_demo_attestation_sent",
                    {
                        "deploymentId": self._active_deployment_id,
                        "challengeId": challenge_value.get("challengeId"),
                        "verified": bool(attestation_result.get("verified", False)),
                    },
                )
            lease_value = result.get("safetyLease")
            if isinstance(lease_value, dict) and self._host_control is not None:
                lease = SafetyLeaseEnvelope.from_mapping(lease_value)
                response = self._host_control.refresh_safety_lease(lease)
                if (
                    response.status is not HostControlResponseStatus.COMPLETED
                    or response.safety_evidence is None
                ):
                    raise RuntimeError(
                        f"Independent safety lease was rejected: {response.reason_code}"
                    )
                self._api.send_safety_evidence(response.safety_evidence.to_mapping())
                self._logger.info(
                    "independent_safety_evidence_sent",
                    {
                        "deploymentId": self._active_deployment_id,
                        "evidenceSequence": (response.safety_evidence.payload.evidence_sequence),
                    },
                )
            else:
                self._logger.warn(
                    "independent_safety_evidence_missing",
                    {
                        "deploymentId": self._active_deployment_id,
                        "reasonCode": (
                            "HOST_CONTROL_UNAVAILABLE"
                            if self._host_control is None
                            else "SAFETY_LEASE_NOT_ISSUED"
                        ),
                    },
                )
            reconciliation_value = result.get("safetyReconciliationAuthorization")
            if isinstance(reconciliation_value, dict) and self._host_control is not None:
                authorization = SafetyReconciliationEnvelope.from_mapping(reconciliation_value)
                response = self._host_control.reconcile_safety_latch(authorization)
                if (
                    response.status is not HostControlResponseStatus.COMPLETED
                    or response.safety_evidence is None
                ):
                    raise RuntimeError(
                        f"Independent safety reconciliation was rejected: {response.reason_code}"
                    )
                self._api.send_safety_evidence(response.safety_evidence.to_mapping())
                self._logger.info(
                    "independent_safety_reconciliation_sent",
                    {
                        "deploymentId": self._active_deployment_id,
                        "evidenceSequence": (response.safety_evidence.payload.evidence_sequence),
                    },
                )
        except Exception as exc:
            self._logger.error("snapshot_failed", {"error": str(exc)})

    def _recover_state(self) -> None:
        global_state = self._deployment_state.load_global()
        if global_state:
            self._terminal_id = global_state.get("terminalId")
            self._host_id = global_state.get("hostId")
            self._active_deployment_id = global_state.get("activeDeploymentId")
            self._logger.info(
                "state_recovered",
                {
                    "terminalId": self._terminal_id,
                    "activeDeploymentId": self._active_deployment_id,
                },
            )

    def _save_state(self) -> None:
        self._deployment_state.save_global(
            {
                "terminalId": self._terminal_id,
                "hostId": self._host_id,
                "activeDeploymentId": self._active_deployment_id,
            }
        )

    def run(self) -> None:
        self._logger.info(
            "agent_starting",
            {
                "hostname": self._hostname,
                "capability": CAPABILITY_STATUS,
                "deploymentRoot": self._settings.deployment_root,
            },
        )

        settings = FoundationSettings.from_environment(
            service_name=self._settings.service_name,
            default_port=self._settings.health_port,
        )
        health_thread = threading.Thread(
            target=run_health_server,
            args=(settings, self._logger),
            daemon=True,
        )
        health_thread.start()

        self._machine_token = _load_api_token(self._settings)
        self._command_signing_key = _load_command_signing_key()
        self._telemetry_signing_key = _load_telemetry_signing_key()
        self._demo_attestation_signing_key = _load_demo_assigned_attestation_signing_key()
        self._account_attestation_lookup_key = _load_account_attestation_lookup_key()

        self._api = ApiClient(
            base_url=self._settings.api_base_url,
            machine_token=self._machine_token,
            agent_id=self._agent_id,
        )

        self._recover_state()

        if not self._terminal_id:
            self._register_host()

        if self._terminal_id:
            self._heartbeat_sender = HeartbeatSender(
                self._api,
                self._terminal_id,
                self._logger,
            )

        self._save_state()

        last_heartbeat = 0.0
        last_cmd_truncate = time.time()
        last_snapshot = 0.0

        self._logger.info(
            "agent_loop_starting",
            {
                "pollInterval": self._settings.poll_interval_seconds,
                "heartbeatInterval": self._settings.heartbeat_interval_seconds,
            },
        )

        while not self._stop_event.is_set():
            try:
                now = time.time()

                if now - last_heartbeat >= self._settings.heartbeat_interval_seconds:
                    self._send_heartbeat()
                    last_heartbeat = now

                if self._active_deployment_id and now - last_snapshot >= _SNAPSHOT_INTERVAL_SECONDS:
                    sequence = self._deployment_state.reserve_telemetry_sequence(
                        self._active_deployment_id
                    )
                    self._send_snapshot(sequence)
                    last_snapshot = now

                self._poll_and_execute()

                if now - last_cmd_truncate >= 3600:
                    removed = self._cmd_store.truncate()
                    if removed:
                        self._logger.info("command_store_truncated", {"removed": removed})
                    last_cmd_truncate = now

                self._stop_event.wait(self._settings.poll_interval_seconds)

            except KeyboardInterrupt:
                break
            except Exception as exc:
                self._logger.error("agent_loop_error", {"error": str(exc)})
                self._stop_event.wait(5)

        self._logger.info("agent_stopping")
        self._adapter.shutdown()
        self._save_state()


def main() -> None:
    settings = AgentSettings.from_environment()
    runner = AgentRunner(settings)
    runner.run()


if __name__ == "__main__":
    main()
