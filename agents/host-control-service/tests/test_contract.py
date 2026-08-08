from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from ruach_host_control_service import (
    HostControlAuthenticator,
    HostControlContractError,
    HostControlRequest,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_KEY = b"k" * 32


def _raw_request(now: datetime) -> dict[str, object]:
    return {
        "schemaVersion": "RT-HOST-4",
        "requestId": str(uuid4()),
        "targetHostId": _HOST_ID,
        "deploymentId": _DEPLOYMENT_ID,
        "operation": "START_TERMINAL",
        "manifestDigest": "a" * 64,
        "runtimeManifest": None,
        "safetyLease": None,
        "safetyReconciliationAuthorization": None,
        "sequence": 1,
        "safetyEpoch": 7,
        "issuedAt": now.isoformat().replace("+00:00", "Z"),
        "expiresAt": (now + timedelta(seconds=20)).isoformat().replace("+00:00", "Z"),
        "nonce": "a_secure_nonce_value_1234",
        "authenticationTag": "0" * 64,
    }


def _signed_request(now: datetime) -> HostControlRequest:
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    return authenticator.sign(HostControlRequest.from_mapping(_raw_request(now)))


def test_signed_fixed_schema_request_is_accepted() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    request = _signed_request(now)

    authenticator.verify(request, now=now + timedelta(seconds=1))


def test_previous_host_control_schema_is_rejected_explicitly() -> None:
    raw = _raw_request(datetime(2026, 7, 29, 12, 0, tzinfo=UTC))
    raw["schemaVersion"] = "RT-HOST-2"

    with pytest.raises(HostControlContractError, match="unsupported"):
        HostControlRequest.from_mapping(raw)


def test_unknown_field_cannot_smuggle_a_path_or_command() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw = _raw_request(now)
    raw["executablePath"] = "C:\\Windows\\System32\\cmd.exe"

    with pytest.raises(HostControlContractError, match="fields"):
        HostControlRequest.from_mapping(raw)


def test_changed_authenticated_content_is_rejected() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    request = _signed_request(now)
    raw = _raw_request(now)
    raw["requestId"] = request.request_id
    raw["operation"] = "STOP_TERMINAL"
    raw["authenticationTag"] = request.authentication_tag
    changed = HostControlRequest.from_mapping(raw)

    with pytest.raises(HostControlContractError, match="authentication"):
        authenticator.verify(changed, now=now)


def test_expired_request_is_rejected() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    request = _signed_request(now)

    with pytest.raises(HostControlContractError, match="expired"):
        authenticator.verify(request, now=now + timedelta(minutes=1))


def test_request_lifetime_is_bounded() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw = _raw_request(now)
    raw["expiresAt"] = (now + timedelta(minutes=5)).isoformat().replace("+00:00", "Z")
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    request = authenticator.sign(HostControlRequest.from_mapping(raw))

    with pytest.raises(HostControlContractError, match="too long"):
        authenticator.verify(request, now=now)


def test_manifest_publication_is_exactly_bound_to_deployment_and_digest() -> None:
    from ruach_host_control_service import RuntimeManifest

    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw = _raw_request(now)
    manifest = {
        "schemaVersion": "RT-HOST-MANIFEST-1",
        "deploymentId": _DEPLOYMENT_ID,
        "generation": 1,
        "brokerEnvironment": "DERIV_DEMO",
        "terminalSha256": "1" * 64,
        "bootstrapConfigSha256": "2" * 64,
        "disabledConfigSha256": "3" * 64,
        "activeConfigSha256": "4" * 64,
        "expert": {"fileName": "example.ex5", "sha256": "5" * 64},
        "settings": None,
        "applicationControlPolicySha256": "6" * 64,
        "dllImportsAllowed": False,
        "sourceCompilationAllowed": False,
    }
    parsed_manifest = RuntimeManifest.from_mapping(manifest)
    raw["operation"] = "PUBLISH_RUNTIME_MANIFEST"
    raw["runtimeManifest"] = manifest
    raw["manifestDigest"] = parsed_manifest.digest

    request = HostControlRequest.from_mapping(raw)
    assert request.runtime_manifest == parsed_manifest

    changed = dict(raw)
    changed["manifestDigest"] = "f" * 64
    with pytest.raises(HostControlContractError, match="digest binding"):
        HostControlRequest.from_mapping(changed)


def test_runtime_manifest_cannot_be_attached_to_an_effect_operation() -> None:
    raw = _raw_request(datetime(2026, 7, 29, 12, 0, tzinfo=UTC))
    raw["runtimeManifest"] = {}

    with pytest.raises(HostControlContractError, match="only"):
        HostControlRequest.from_mapping(raw)


def test_safety_lease_is_allowed_only_for_the_exact_refresh_operation() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw = _raw_request(now)
    lease = {
        "payload": {
            "schemaVersion": "RT-SAFETY-LEASE-1",
            "hostId": _HOST_ID,
            "terminalInstanceId": "33333333-3333-4333-8333-333333333333",
            "deploymentId": _DEPLOYMENT_ID,
            "runtimeManifestDigest": "a" * 64,
            "safetyEpoch": 7,
            "telemetrySequence": 9,
            "telemetryDigest": "b" * 64,
            "capturedAt": now.isoformat().replace("+00:00", "Z"),
            "issuedAt": now.isoformat().replace("+00:00", "Z"),
            "expiresAt": (now + timedelta(seconds=10)).isoformat().replace("+00:00", "Z"),
            "automatedTrading": False,
            "authorizedRuntimeState": "STOPPED",
            "nonce": "safety_lease_nonce_value_12345",
        },
        "payloadDigest": "c" * 64,
        "signatureAlgorithm": "HMAC-SHA256-RT-SAFETY-LEASE-1",
        "signingKeyId": "local-safety-lease-hmac-v1",
        "signature": "d" * 64,
    }
    raw["operation"] = "REFRESH_SAFETY_LEASE"
    raw["safetyLease"] = lease

    request = HostControlRequest.from_mapping(raw)
    assert request.safety_lease is not None
    assert request.safety_lease.payload.telemetry_sequence == 9

    changed = _raw_request(now)
    changed["safetyLease"] = lease
    with pytest.raises(HostControlContractError, match="only"):
        HostControlRequest.from_mapping(changed)


def test_reconciliation_authorization_is_allowed_only_for_the_exact_operation() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw = _raw_request(now)
    authorization = {
        "payload": {
            "schemaVersion": "RT-SAFETY-RECONCILIATION-1",
            "reconciliationId": "55555555-5555-4555-8555-555555555555",
            "hostId": _HOST_ID,
            "terminalInstanceId": "33333333-3333-4333-8333-333333333333",
            "deploymentId": _DEPLOYMENT_ID,
            "runtimeManifestDigest": "a" * 64,
            "safetyEpoch": 7,
            "telemetrySequence": 9,
            "telemetryDigest": "b" * 64,
            "issuedAt": now.isoformat().replace("+00:00", "Z"),
            "expiresAt": (now + timedelta(seconds=10)).isoformat().replace("+00:00", "Z"),
            "nonce": "safety_reconciliation_nonce_123",
            "connected": True,
            "isDemo": True,
            "accountMode": "HEDGING",
            "automatedTradingDisabled": True,
            "pendingOrderCount": 0,
            "safetyActionsConfirmed": True,
            "authorizedTargetState": "STOPPED",
        },
        "payloadDigest": "c" * 64,
        "signatureAlgorithm": "HMAC-SHA256-RT-SAFETY-RECONCILIATION-1",
        "signingKeyId": "local-safety-reconciliation-hmac-v1",
        "signature": "d" * 64,
    }
    raw["operation"] = "RECONCILE_SAFETY_LATCH"
    raw["safetyReconciliationAuthorization"] = authorization

    request = HostControlRequest.from_mapping(raw)
    assert request.safety_reconciliation_authorization is not None
    assert (
        request.safety_reconciliation_authorization.payload.reconciliation_id
        == "55555555-5555-4555-8555-555555555555"
    )

    changed = _raw_request(now)
    changed["safetyReconciliationAuthorization"] = authorization
    with pytest.raises(HostControlContractError, match="only"):
        HostControlRequest.from_mapping(changed)
