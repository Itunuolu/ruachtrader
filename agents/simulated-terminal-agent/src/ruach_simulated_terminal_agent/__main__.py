from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from typing import Any

from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server
from ruach_terminal_agent.command_poller import CommandExpiredError, CommandVerifier
from ruach_terminal_agent.config import AgentSettings
from ruach_terminal_agent.heartbeat import ApiClient, HeartbeatSender
from ruach_terminal_agent.mt5_adapter import FakeMt5Adapter
from ruach_terminal_agent.provisioning import OPERATION_FAILED, ProvisioningOrchestrator
from ruach_terminal_agent.state_manager import (
    CompletedCommandStore,
    DeploymentStateStore,
    LocalLogStore,
)

from . import SIMULATION_CAPABILITY_STATUS


class SimulatedAgentRunner:
    def __init__(self, settings: AgentSettings) -> None:
        self._settings = settings
        self._logger = StructuredLogger(settings.service_name)
        self._stop_event = threading.Event()

        self._hostname = "simulated-host"
        self._agent_id = settings.agent_id or f"sim-{self._hostname}"
        self._terminal_id: str | None = None
        self._host_id: str | None = None
        self._active_deployment_id: str | None = None
        self._adapter = FakeMt5Adapter()

        local_state_path = os.path.join(settings.deployment_root, ".agent_state")
        os.makedirs(local_state_path, exist_ok=True)
        self._cmd_store = CompletedCommandStore(local_state_path)
        self._deployment_state = DeploymentStateStore(local_state_path)
        self._local_log = LocalLogStore(local_state_path)

        self._machine_token = os.environ.get("AGENT_API_TOKEN", "")
        if len(self._machine_token.encode("utf-8")) < 32:
            raise RuntimeError("AGENT_API_TOKEN must contain at least 32 UTF-8 bytes")
        self._command_signing_key = os.environ.get("COMMAND_SIGNING_KEY", "")
        if len(self._command_signing_key.encode("utf-8")) < 32:
            raise RuntimeError("COMMAND_SIGNING_KEY must contain at least 32 UTF-8 bytes")

        self._api: ApiClient | None = None
        self._heartbeat_sender: HeartbeatSender | None = None

        self._provisioning = self._build_provisioning()

    def _build_provisioning(self) -> ProvisioningOrchestrator:
        def noop() -> None:
            pass

        def identity(x: str) -> str:
            return x

        def ok_dict() -> dict[str, Any]:
            return {"status": "simulated"}

        def ok_list() -> list[str]:
            return []

        return ProvisioningOrchestrator(
            create_directory=noop,
            place_ex5=identity,
            place_settings=identity,
            write_config=lambda _: "/simulated/config",
            verify_directory=lambda: True,
            clean_up=noop,
            quarantine_unexpected=lambda _: [],
            adapter_initialize=lambda _: None,
            adapter_login=lambda _a, _p, _s: None,
            adapter_start=noop,
            adapter_stop=noop,
            adapter_restart=noop,
            adapter_get_snapshot=ok_dict,
            adapter_close_position=lambda _: None,
            adapter_close_all=noop,
            adapter_get_status=ok_dict,
            download_file=lambda url, _: url,
            download_credential_package=lambda _: {
                "accountNumber": "123456",
                "server": "demo.server.com",
                "password": "simulated",
            },
            download_url=lambda key: f"http://localhost:9000/simulated/{key}",
        )

    def _register_host(self) -> str | None:
        if self._api is None:
            return None
        try:
            result = self._api.register_host(self._hostname, SIMULATION_CAPABILITY_STATUS)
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
                poll_result = self._api.poll_commands(self._terminal_id, self._active_deployment_id)
                command = poll_result.command
        except RuntimeError as exc:
            self._logger.warn("command_poll_failed", {"error": str(exc)})
            return

        if command is None:
            return

        raw = command

        try:
            verifier = CommandVerifier(self._command_signing_key)
            cmd = verifier.verify(raw)

            if cmd.terminal_id != self._terminal_id:
                raise RuntimeError(f"Command bound to terminal {cmd.terminal_id}")

            if self._cmd_store.contains(cmd.command_id):
                self._logger.warn("command_replay_prevented", {"commandId": cmd.command_id})
                return

            if not self._deployment_state.advance_command_epochs(
                cmd.deployment_id,
                cmd.control_plane_epoch,
                cmd.safety_epoch,
            ):
                raise CommandExpiredError("Command has a stale control or safety epoch")

            self._active_deployment_id = cmd.deployment_id

            self._api.report_result(
                cmd.command_id,
                "executing",
            )

            output = self._execute_command(cmd)

            self._api.report_result(
                cmd.command_id, output.status, output.output, output.error_message
            )
            self._cmd_store.record(cmd.command_id)
            self._local_log.append(f"{cmd.command_id}|{cmd.command_type}|{output.status}")

            self._logger.info(
                "command_completed",
                {
                    "commandId": cmd.command_id,
                    "commandType": cmd.command_type,
                    "status": output.status,
                },
            )

        except CommandExpiredError as exc:
            self._logger.warn("command_expired", {"error": str(exc)})
            if self._api and raw.get("command_id"):
                self._api.report_result(raw["command_id"], "expired", error_message=str(exc))
        except Exception as exc:
            self._logger.error("command_execution_failed", {"error": str(exc)})
            if self._api and raw.get("command_id"):
                self._api.report_result(raw["command_id"], "failed", error_message=str(exc))

    def _execute_command(self, cmd: Any) -> Any:
        from ruach_terminal_agent.provisioning import CommandOutput

        cmd_type = cmd.command_type

        if cmd_type == "PROVISION":
            self._logger.info("simulating_provision", {"deploymentId": cmd.deployment_id})
            return CommandOutput(
                status="completed",
                output={
                    "simulated": True,
                    "provisioning": "ok",
                    "connected": True,
                    "isDemo": True,
                },
                error_message=None,
            )
        elif cmd_type == "INSTALL_EA":
            self._logger.info("simulating_install_ea", {"deploymentId": cmd.deployment_id})
            generation = self._deployment_state.reserve_runtime_manifest_generation(
                cmd.deployment_id
            )
            manifest_digest = hashlib.sha256(
                json.dumps(
                    {
                        "deploymentId": cmd.deployment_id,
                        "generation": generation,
                        "payload": cmd.payload,
                        "simulationOnly": True,
                    },
                    ensure_ascii=True,
                    separators=(",", ":"),
                    sort_keys=True,
                ).encode("ascii")
            ).hexdigest()
            self._deployment_state.record_runtime_manifest_candidate(
                cmd.deployment_id,
                generation,
                manifest_digest,
            )
            self._deployment_state.commit_runtime_manifest(
                cmd.deployment_id,
                generation,
                manifest_digest,
            )
            return CommandOutput(
                status="completed",
                output={
                    "simulated": True,
                    "eaInstalled": True,
                    "runtimeManifestDigest": manifest_digest,
                    "runtimeManifestGeneration": generation,
                },
                error_message=None,
            )
        elif cmd_type == "START_EA":
            generation = cmd.payload.get("runtimeManifestGeneration")
            binding = self._deployment_state.runtime_manifest_binding(cmd.deployment_id)
            if binding != (cmd.manifest_digest, generation):
                return CommandOutput(
                    status="failed",
                    output={"simulated": True},
                    error_message=(
                        "START_EA runtime manifest binding does not match simulator state"
                    ),
                )
            return CommandOutput(
                status="failed",
                output={"simulated": True, "activationGate": "M7"},
                error_message="TRADING_ACTIVATION_GATE_CLOSED",
            )
        elif cmd_type == "STOP_EA":
            # The API accepts a stop only with the facts MT5 would report, so
            # the simulator states them too, flagged as simulated.
            return CommandOutput(
                status="completed",
                output={"simulated": True, "automatedTrading": False, "orders": 0},
                error_message=None,
            )
        elif cmd_type == "RESTART_TERMINAL":
            return CommandOutput(status="completed", output={"simulated": True}, error_message=None)
        elif cmd_type == "COLLECT_SNAPSHOT":
            return CommandOutput(
                status="completed",
                output={"equity": 10000, "balance": 10000, "margin": 0},
                error_message=None,
            )
        elif cmd_type == "CLOSE_POSITION":
            return CommandOutput(status="completed", output={"closed": True}, error_message=None)
        elif cmd_type == "CLOSE_ALL":
            return CommandOutput(status="completed", output={"closed": True}, error_message=None)
        elif cmd_type == "TERMINATE_DEPLOYMENT":
            return CommandOutput(
                status="completed", output={"terminated": True}, error_message=None
            )
        elif cmd_type == "DISABLE_AUTOMATED_TRADING":
            return CommandOutput(
                status="completed",
                output={"simulated": True, "automatedTrading": False},
                error_message=None,
            )
        elif cmd_type == "ENABLE_AUTOMATED_TRADING":
            # Same as the terminal agent: there is nothing to switch on.
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message="Automated trading can only be enabled by START_EA on this terminal",
            )
        else:
            return CommandOutput(
                status=OPERATION_FAILED,
                output=None,
                error_message=f"Unknown command type: {cmd_type}",
            )

    def _send_heartbeat(self) -> None:
        if self._heartbeat_sender is None:
            return
        try:
            payload = {
                "connected": True,
                "isDemo": True,
                "tradeAllowed": True,
                "automatedTrading": False,
            }
            self._heartbeat_sender.send("connected", payload)
        except Exception as exc:
            self._logger.error("heartbeat_error", {"error": str(exc)})

    def _recover_state(self) -> None:
        global_state = self._deployment_state.load_global()
        if global_state:
            self._terminal_id = global_state.get("terminalId")
            self._host_id = global_state.get("hostId")
            self._active_deployment_id = global_state.get("activeDeploymentId")
            self._logger.info("state_recovered", {"terminalId": self._terminal_id})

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
            "simulated_agent_starting",
            {
                "hostname": self._hostname,
                "capability": SIMULATION_CAPABILITY_STATUS,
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

        self._api = ApiClient(
            base_url=self._settings.api_base_url,
            machine_token=self._machine_token,
            agent_id=self._agent_id,
        )

        self._recover_state()

        if not self._terminal_id:
            self._register_host()

        if self._terminal_id:
            self._heartbeat_sender = HeartbeatSender(self._api, self._terminal_id, self._logger)

        self._save_state()

        last_heartbeat = 0.0
        last_cmd_truncate = time.time()

        self._logger.info(
            "simulated_agent_loop_starting",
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

        self._logger.info("simulated_agent_stopping")
        self._adapter.shutdown()
        self._save_state()


def main() -> None:
    settings = AgentSettings.from_environment()
    runner = SimulatedAgentRunner(settings)
    runner.run()


if __name__ == "__main__":
    main()
