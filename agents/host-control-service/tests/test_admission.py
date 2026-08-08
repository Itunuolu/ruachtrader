from __future__ import annotations

import tempfile
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from ruach_host_control_service import (
    AdmissionStatus,
    HostControlAdmissionService,
    HostControlAuthenticator,
    HostControlContractError,
    HostControlJournal,
    HostControlRequest,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_KEY = b"a" * 32


def _raw(now: datetime, sequence: int = 1) -> dict[str, object]:
    return {
        "schemaVersion": "RT-HOST-4",
        "requestId": str(uuid4()),
        "targetHostId": _HOST_ID,
        "deploymentId": _DEPLOYMENT_ID,
        "operation": "QUERY_STATUS",
        "manifestDigest": "d" * 64,
        "runtimeManifest": None,
        "safetyLease": None,
        "safetyReconciliationAuthorization": None,
        "sequence": sequence,
        "safetyEpoch": 1,
        "issuedAt": now.isoformat().replace("+00:00", "Z"),
        "expiresAt": (now + timedelta(seconds=20)).isoformat().replace("+00:00", "Z"),
        "nonce": "admission_nonce_value_12345",
        "authenticationTag": "0" * 64,
    }


def _signed_raw(now: datetime, sequence: int = 1) -> dict[str, object]:
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    request = authenticator.sign(HostControlRequest.from_mapping(_raw(now, sequence)))
    raw = _raw(now, sequence)
    raw.update(
        {
            "requestId": request.request_id,
            "authenticationTag": request.authentication_tag,
        }
    )
    return raw


def test_invalid_authentication_does_not_advance_the_durable_fence() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        service = HostControlAdmissionService(
            HostControlAuthenticator(_KEY, _HOST_ID),
            HostControlJournal(temporary),
        )
        invalid = _signed_raw(now)
        invalid["authenticationTag"] = "f" * 64

        with pytest.raises(HostControlContractError, match="authentication"):
            service.admit(invalid, now=now)

        valid = _signed_raw(now)
        result = service.admit(valid, now=now)
        assert result.admission.status is AdmissionStatus.NEW


def test_exact_retransmission_returns_duplicate_without_a_second_effect() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        service = HostControlAdmissionService(
            HostControlAuthenticator(_KEY, _HOST_ID),
            HostControlJournal(temporary),
        )
        raw = _signed_raw(now)

        first = service.admit(raw, now=now)
        second = service.admit(raw, now=now)

        assert first.admission.status is AdmissionStatus.NEW
        assert second.admission.status is AdmissionStatus.DUPLICATE
