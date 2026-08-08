from __future__ import annotations

import tempfile
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from ruach_host_control_service import (
    ApplicationControlPreflight,
    HostControlAdmissionService,
    HostControlAuthenticator,
    HostControlJournal,
    HostControlRequest,
    HostControlRequestProcessor,
    HostControlResponseAuthenticator,
    HostControlResponseStatus,
    HostRuntimeState,
    RuntimeArtifact,
    RuntimeManifest,
    RuntimeManifestError,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_KEY = b"p" * 32


def _request(
    now: datetime,
    operation: str,
    sequence: int = 1,
    runtime_manifest: RuntimeManifest | None = None,
) -> HostControlRequest:
    raw: dict[str, object] = {
        "schemaVersion": "RT-HOST-4",
        "requestId": str(uuid4()),
        "targetHostId": _HOST_ID,
        "deploymentId": _DEPLOYMENT_ID,
        "operation": operation,
        "manifestDigest": runtime_manifest.digest if runtime_manifest is not None else "e" * 64,
        "runtimeManifest": (
            runtime_manifest.to_mapping() if runtime_manifest is not None else None
        ),
        "safetyLease": None,
        "safetyReconciliationAuthorization": None,
        "sequence": sequence,
        "safetyEpoch": 3,
        "issuedAt": now.isoformat().replace("+00:00", "Z"),
        "expiresAt": (now + timedelta(seconds=20)).isoformat().replace("+00:00", "Z"),
        "nonce": "processor_nonce_value_12345",
        "authenticationTag": "0" * 64,
    }
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    return authenticator.sign(HostControlRequest.from_mapping(raw))


def _preflight(enforced: bool) -> ApplicationControlPreflight:
    collections = ("Exe", "Dll", "Script") if enforced else ()
    return ApplicationControlPreflight(
        operating_system_supported=True,
        application_identity_service_running=enforced,
        enforced_collections=collections,
        collections_with_rules=collections,
        policy_digest_verified=enforced,
    )


def _manifest() -> RuntimeManifest:
    return RuntimeManifest(
        deployment_id=_DEPLOYMENT_ID,
        generation=1,
        terminal_sha256="1" * 64,
        bootstrap_config_sha256="2" * 64,
        disabled_config_sha256="3" * 64,
        active_config_sha256="4" * 64,
        expert=RuntimeArtifact("example.ex5", "5" * 64),
        settings=None,
        application_control_policy_sha256="6" * 64,
    )


def _processor(
    temporary: str,
    enforced: bool = False,
    publish: Callable[[RuntimeManifest], str] | None = None,
) -> HostControlRequestProcessor:
    journal = HostControlJournal(temporary)
    return HostControlRequestProcessor(
        HostControlAdmissionService(
            HostControlAuthenticator(_KEY, _HOST_ID),
            journal,
        ),
        journal,
        HostControlResponseAuthenticator(_KEY),
        lambda: _preflight(enforced),
        lambda _deployment_id, _digest: _manifest(),
        publish,
    )


def test_start_remains_gated_even_when_application_control_is_eligible() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        request = _request(now, "START_TERMINAL")
        response = _processor(temporary, enforced=True).process(
            request.to_mapping(),
            now=now,
        )

        assert response.status is HostControlResponseStatus.REJECTED
        assert response.reason_code == "TRADING_ACTIVATION_GATE_CLOSED"
        assert response.runtime_state is HostRuntimeState.BLOCKED
        assert response.application_control_eligible


def test_query_reports_blocked_and_stop_reports_unknown() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        processor = _processor(temporary)
        query = processor.process(
            _request(now, "QUERY_STATUS", sequence=1).to_mapping(),
            now=now,
        )
        stop = processor.process(
            _request(now, "STOP_TERMINAL", sequence=2).to_mapping(),
            now=now,
        )

        assert query.status is HostControlResponseStatus.COMPLETED
        assert query.runtime_state is HostRuntimeState.BLOCKED
        assert stop.status is HostControlResponseStatus.OUTCOME_UNKNOWN
        assert stop.runtime_state is HostRuntimeState.UNKNOWN


def test_duplicate_returns_the_exact_durable_result_without_reprocessing() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    calls = 0

    def preflight() -> ApplicationControlPreflight:
        nonlocal calls
        calls += 1
        return _preflight(False)

    with tempfile.TemporaryDirectory() as temporary:
        first_journal = HostControlJournal(temporary)
        first_processor = HostControlRequestProcessor(
            HostControlAdmissionService(
                HostControlAuthenticator(_KEY, _HOST_ID),
                first_journal,
            ),
            first_journal,
            HostControlResponseAuthenticator(_KEY),
            preflight,
            lambda _deployment_id, _digest: _manifest(),
        )
        request = _request(now, "QUERY_STATUS")

        first = first_processor.process(request.to_mapping(), now=now)

        restarted_journal = HostControlJournal(temporary)
        restarted_processor = HostControlRequestProcessor(
            HostControlAdmissionService(
                HostControlAuthenticator(_KEY, _HOST_ID),
                restarted_journal,
            ),
            restarted_journal,
            HostControlResponseAuthenticator(_KEY),
            lambda: (_ for _ in ()).throw(RuntimeError("must not be called")),
            lambda _deployment_id, _digest: (_ for _ in ()).throw(
                RuntimeError("must not be called")
            ),
        )
        second = restarted_processor.process(
            request.to_mapping(),
            now=now + timedelta(seconds=1),
        )

        assert first.to_mapping() == second.to_mapping()
        assert calls == 1


def test_invalid_manifest_is_durably_rejected_before_policy_or_runtime_checks() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    policy_calls = 0

    def preflight() -> ApplicationControlPreflight:
        nonlocal policy_calls
        policy_calls += 1
        return _preflight(True)

    def missing_manifest(_deployment_id: str, _digest: str) -> RuntimeManifest:
        raise RuntimeManifestError("not available")

    with tempfile.TemporaryDirectory() as temporary:
        journal = HostControlJournal(temporary)
        processor = HostControlRequestProcessor(
            HostControlAdmissionService(
                HostControlAuthenticator(_KEY, _HOST_ID),
                journal,
            ),
            journal,
            HostControlResponseAuthenticator(_KEY),
            preflight,
            missing_manifest,
        )
        request = _request(now, "START_TERMINAL")

        first = processor.process(request.to_mapping(), now=now)
        duplicate = processor.process(request.to_mapping(), now=now + timedelta(seconds=1))

        assert first.status is HostControlResponseStatus.REJECTED
        assert first.reason_code == "RUNTIME_MANIFEST_INVALID"
        assert first.runtime_state is HostRuntimeState.BLOCKED
        assert first.to_mapping() == duplicate.to_mapping()
        assert policy_calls == 0


def test_manifest_publication_is_durable_and_does_not_enable_trading() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    published: list[RuntimeManifest] = []
    manifest = _manifest()

    with tempfile.TemporaryDirectory() as temporary:
        processor = _processor(
            temporary,
            enforced=True,
            publish=lambda candidate: published.append(candidate) or candidate.digest,
        )
        request = _request(
            now,
            "PUBLISH_RUNTIME_MANIFEST",
            runtime_manifest=manifest,
        )

        first = processor.process(request.to_mapping(), now=now)
        duplicate = processor.process(
            request.to_mapping(),
            now=now + timedelta(seconds=1),
        )

        assert first.status is HostControlResponseStatus.COMPLETED
        assert first.reason_code == "RUNTIME_MANIFEST_PUBLISHED"
        assert first.runtime_state is HostRuntimeState.STOPPED
        assert first.to_mapping() == duplicate.to_mapping()
        assert published == [manifest]
