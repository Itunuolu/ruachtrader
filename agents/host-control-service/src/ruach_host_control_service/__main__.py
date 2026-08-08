import threading
import time

from ruach_agent_common import FoundationSettings, StructuredLogger, run_health_server

from . import (
    HOST_CONTROL_CAPABILITY_STATUS,
    HostControlAdmissionService,
    HostControlAuthenticator,
    HostControlJournal,
    HostControlRequestProcessor,
    HostControlResponseAuthenticator,
    HostControlSettings,
    HostRuntimeSupervisor,
    IndependentSafetyGuard,
    RuntimeManifestStore,
    WindowsApplicationControlProbe,
)
from .named_pipe import (
    FatalHostControlPipeError,
    HostControlPipeServer,
    WindowsNamedPipeListener,
)


def main() -> None:
    settings = FoundationSettings.from_environment(
        service_name="ruach-host-control-service",
        default_port=3103,
    )
    logger = StructuredLogger(settings.service_name)
    logger.info("capability_status", {"status": HOST_CONTROL_CAPABILITY_STATUS})
    host_control_settings = HostControlSettings.from_environment()
    application_control = WindowsApplicationControlProbe(
        expected_policy_digest=(host_control_settings.expected_applocker_policy_sha256)
    ).inspect()
    logger.info(
        "application_control_preflight",
        {
            "applicationIdentityRunning": (
                application_control.application_identity_service_running
            ),
            "collectionsEnforced": list(application_control.enforced_collections),
            "collectionsWithRules": list(application_control.collections_with_rules),
            "policyDigestVerified": application_control.policy_digest_verified,
            "runtimeLaunchEligible": application_control.enforced,
        },
    )
    if not host_control_settings.ipc_configured:
        logger.warn(
            "host_control_ipc_disabled",
            {"reasonCode": "IPC_CONFIGURATION_ABSENT"},
        )
        run_health_server(settings, logger)
        return

    host_id = host_control_settings.host_id
    service_sid = host_control_settings.service_sid
    agent_sid = host_control_settings.agent_sid
    authentication_key = host_control_settings.authentication_key
    safety_lease_verification_key = host_control_settings.safety_lease_verification_key
    safety_reconciliation_verification_key = (
        host_control_settings.safety_reconciliation_verification_key
    )
    safety_evidence_signing_key = host_control_settings.safety_evidence_signing_key
    state_root = host_control_settings.state_root
    instance_root = host_control_settings.instance_root
    assert host_id is not None
    assert service_sid is not None
    assert agent_sid is not None
    assert authentication_key is not None
    assert safety_lease_verification_key is not None
    assert safety_reconciliation_verification_key is not None
    assert safety_evidence_signing_key is not None
    assert state_root is not None
    assert instance_root is not None

    journal = HostControlJournal(state_root)
    manifest_store = RuntimeManifestStore(
        state_root,
        instance_root,
        expected_application_control_policy_sha256=(
            host_control_settings.expected_applocker_policy_sha256
        ),
    )
    runtime_supervisor = HostRuntimeSupervisor()
    safety_guard = IndependentSafetyGuard(
        state_root,
        host_id,
        safety_lease_verification_key,
        safety_reconciliation_verification_key,
        safety_evidence_signing_key,
        resolve_manifest=manifest_store.resolve,
        runtime_state=runtime_supervisor.state,
        contain_runtime=runtime_supervisor.contain,
    )
    processor = HostControlRequestProcessor(
        HostControlAdmissionService(
            HostControlAuthenticator(authentication_key, host_id),
            journal,
        ),
        journal,
        HostControlResponseAuthenticator(authentication_key),
        lambda: WindowsApplicationControlProbe(
            expected_policy_digest=(host_control_settings.expected_applocker_policy_sha256)
        ).inspect(),
        manifest_store.resolve,
        manifest_store.publish,
        safety_guard,
    )
    server = HostControlPipeServer(
        WindowsNamedPipeListener(service_sid, agent_sid),
        processor,
    )
    health_thread = threading.Thread(
        target=run_health_server,
        args=(settings, logger),
        daemon=True,
    )
    health_thread.start()
    guard_thread = threading.Thread(
        target=_monitor_safety_guard,
        args=(safety_guard, logger),
        daemon=True,
    )
    guard_thread.start()
    logger.info("host_control_ipc_listening")
    while True:
        try:
            response = server.serve_once()
            logger.info(
                "host_control_request_completed",
                {
                    "deploymentId": response.deployment_id,
                    "reasonCode": response.reason_code,
                    "requestId": response.request_id,
                    "runtimeState": response.runtime_state.value,
                    "status": response.status.value,
                },
            )
        except KeyboardInterrupt:
            logger.info("service_stopping")
            return
        except FatalHostControlPipeError:
            logger.error(
                "host_control_identity_restore_failed",
                {"reasonCode": "PRIVILEGED_IDENTITY_RESTORE_FAILED"},
            )
            raise
        except Exception as exc:
            logger.warn(
                "host_control_request_rejected",
                {"errorType": type(exc).__name__},
            )


def _monitor_safety_guard(
    safety_guard: IndependentSafetyGuard,
    logger: StructuredLogger,
) -> None:
    while True:
        try:
            for evidence in safety_guard.enforce_staleness():
                logger.warn(
                    "independent_safety_containment",
                    {
                        "deploymentId": evidence.payload.deployment_id,
                        "evidenceSequence": evidence.payload.evidence_sequence,
                        "reasonCode": evidence.payload.reason_code,
                    },
                )
        except Exception as exc:
            logger.error(
                "independent_safety_monitor_failed",
                {"errorType": type(exc).__name__},
            )
        time.sleep(1)


if __name__ == "__main__":
    main()
