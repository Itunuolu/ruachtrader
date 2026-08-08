from __future__ import annotations

import hashlib
import hmac
import json
import tempfile
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest
from ruach_host_control_service import (
    IndependentSafetyGuard,
    SafetyContractError,
    SafetyGuardError,
    SafetyGuardStatus,
    SafetyLeaseEnvelope,
    SafetyLeasePayload,
    SafetyReconciliationEnvelope,
    SafetyReconciliationPayload,
    SafetyRuntimeState,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_TERMINAL_ID = "33333333-3333-4333-8333-333333333333"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_LEASE_KEY = b"l" * 32
_RECONCILIATION_KEY = b"r" * 32
_EVIDENCE_KEY = b"e" * 32


def _canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"), sort_keys=True).encode(
        "ascii"
    )


def _lease(now: datetime, *, sequence: int = 7, epoch: int = 3) -> SafetyLeaseEnvelope:
    payload = SafetyLeasePayload(
        host_id=_HOST_ID,
        terminal_instance_id=_TERMINAL_ID,
        deployment_id=_DEPLOYMENT_ID,
        runtime_manifest_digest="a" * 64,
        safety_epoch=epoch,
        telemetry_sequence=sequence,
        telemetry_digest=f"{sequence:064x}",
        captured_at=now,
        issued_at=now,
        expires_at=now + timedelta(seconds=10),
        automated_trading=False,
        nonce="safety_lease_nonce_value_12345",
    )
    payload_digest = hashlib.sha256(_canonical(payload.to_mapping())).hexdigest()
    signature_payload = {
        "deployment_id": _DEPLOYMENT_ID,
        "expires_at": (now + timedelta(seconds=10))
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z"),
        "host_id": _HOST_ID,
        "issued_at": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "payload_digest": payload_digest,
        "schema_version": "RT-SAFETY-LEASE-1",
        "signature_algorithm": "HMAC-SHA256-RT-SAFETY-LEASE-1",
        "signing_key_id": "local-safety-lease-hmac-v1",
        "terminal_instance_id": _TERMINAL_ID,
    }
    signature = hmac.new(
        _LEASE_KEY,
        b"RT-SAFETY-LEASE-1\x00" + _canonical(signature_payload),
        hashlib.sha256,
    ).hexdigest()
    return SafetyLeaseEnvelope(payload, payload_digest, signature)


def _reconciliation(
    now: datetime,
    *,
    reconciliation_id: str = "88888888-8888-4888-8888-888888888888",
    sequence: int = 8,
    epoch: int = 4,
    telemetry_digest: str | None = None,
) -> SafetyReconciliationEnvelope:
    payload = SafetyReconciliationPayload(
        reconciliation_id=reconciliation_id,
        host_id=_HOST_ID,
        terminal_instance_id=_TERMINAL_ID,
        deployment_id=_DEPLOYMENT_ID,
        runtime_manifest_digest="a" * 64,
        safety_epoch=epoch,
        telemetry_sequence=sequence,
        telemetry_digest=telemetry_digest or f"{sequence:064x}",
        issued_at=now,
        expires_at=now + timedelta(seconds=10),
        nonce="safety_reconciliation_nonce_123",
    )
    payload_digest = hashlib.sha256(_canonical(payload.to_mapping())).hexdigest()
    signature_payload = {
        "deployment_id": _DEPLOYMENT_ID,
        "expires_at": (now + timedelta(seconds=10))
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z"),
        "host_id": _HOST_ID,
        "issued_at": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "payload_digest": payload_digest,
        "reconciliation_id": reconciliation_id,
        "schema_version": "RT-SAFETY-RECONCILIATION-1",
        "signature_algorithm": "HMAC-SHA256-RT-SAFETY-RECONCILIATION-1",
        "signing_key_id": "local-safety-reconciliation-hmac-v1",
        "terminal_instance_id": _TERMINAL_ID,
    }
    signature = hmac.new(
        _RECONCILIATION_KEY,
        b"RT-SAFETY-RECONCILIATION-1\x00" + _canonical(signature_payload),
        hashlib.sha256,
    ).hexdigest()
    return SafetyReconciliationEnvelope(payload, payload_digest, signature)


def _guard(
    temporary: str,
    *,
    runtime_state: SafetyRuntimeState = SafetyRuntimeState.STOPPED,
    contained: bool = True,
) -> IndependentSafetyGuard:
    return IndependentSafetyGuard(
        temporary,
        _HOST_ID,
        _LEASE_KEY,
        _RECONCILIATION_KEY,
        _EVIDENCE_KEY,
        resolve_manifest=lambda _deployment_id, _digest: object(),
        runtime_state=lambda _deployment_id: runtime_state,
        contain_runtime=lambda _deployment_id: contained,
    )


def test_current_signed_lease_produces_manifest_bound_healthy_evidence() -> None:
    now = datetime(2026, 7, 30, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        evidence = _guard(temporary).refresh(
            _lease(now),
            application_control_eligible=True,
            now=now,
        )

        assert evidence.payload.guard_status is SafetyGuardStatus.HEALTHY
        assert evidence.payload.runtime_state is SafetyRuntimeState.STOPPED
        assert evidence.payload.automated_trading_disabled
        assert evidence.payload.telemetry_sequence == 7
        assert evidence.payload.reason_code == "LEASE_CURRENT_SAFE_STOPPED"
        assert SafetyLeaseEnvelope.from_mapping(_lease(now).to_mapping()) == _lease(now)


def test_bad_signature_and_sequence_or_epoch_rollback_are_rejected() -> None:
    now = datetime(2026, 7, 30, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        guard = _guard(temporary)
        lease = _lease(now)
        with pytest.raises(SafetyContractError, match="signature"):
            guard.refresh(
                replace(lease, signature="0" * 64),
                application_control_eligible=True,
                now=now,
            )

        guard.refresh(lease, application_control_eligible=True, now=now)
        with pytest.raises(SafetyGuardError, match="sequence"):
            guard.refresh(
                _lease(now + timedelta(seconds=1), sequence=6, epoch=3),
                application_control_eligible=True,
                now=now + timedelta(seconds=1),
            )
        with pytest.raises(SafetyGuardError, match="epoch"):
            guard.refresh(
                _lease(now + timedelta(seconds=1), sequence=8, epoch=2),
                application_control_eligible=True,
                now=now + timedelta(seconds=1),
            )


def test_expired_lease_independently_contains_and_invalidates_health() -> None:
    now = datetime(2026, 7, 30, 12, 0, tzinfo=UTC)
    contained: list[str] = []
    with tempfile.TemporaryDirectory() as temporary:
        guard = IndependentSafetyGuard(
            temporary,
            _HOST_ID,
            _LEASE_KEY,
            _RECONCILIATION_KEY,
            _EVIDENCE_KEY,
            resolve_manifest=lambda _deployment_id, _digest: object(),
            runtime_state=lambda _deployment_id: SafetyRuntimeState.STOPPED,
            contain_runtime=lambda deployment_id: contained.append(deployment_id) is None,
        )
        guard.refresh(_lease(now), application_control_eligible=True, now=now)
        evidence = guard.enforce_staleness(now=now + timedelta(seconds=11))

        assert contained == [_DEPLOYMENT_ID]
        assert len(evidence) == 1
        assert evidence[0].payload.guard_status is SafetyGuardStatus.CONTAINED
        assert evidence[0].payload.reason_code == "SAFETY_LEASE_EXPIRED_CONTAINED"

        reconnected = guard.refresh(
            _lease(now + timedelta(seconds=12), sequence=8, epoch=4),
            application_control_eligible=True,
            now=now + timedelta(seconds=12),
        )
        assert reconnected.payload.guard_status is SafetyGuardStatus.CONTAINED
        assert reconnected.payload.reason_code == "SAFETY_RECONCILIATION_REQUIRED"


def test_signed_one_time_reconciliation_is_the_only_latch_clear_path() -> None:
    now = datetime(2026, 7, 30, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        guard = _guard(temporary)
        guard.refresh(_lease(now), application_control_eligible=True, now=now)
        guard.enforce_staleness(now=now + timedelta(seconds=11))
        contained = guard.refresh(
            _lease(now + timedelta(seconds=12), sequence=8, epoch=4),
            application_control_eligible=True,
            now=now + timedelta(seconds=12),
        )
        assert contained.payload.guard_status is SafetyGuardStatus.CONTAINED

        authorization = _reconciliation(now + timedelta(seconds=12))
        assert (
            authorization.payload_digest
            == "fb4f98ea350c1757175103ac4bb79e2d85bdba2db65daf4bf7a26b3e81997a63"
        )
        assert (
            authorization.signature
            == "a017f102a1d23afc5697c2fc88a768f60ae246f2391e31bd94d53c9876d688b9"
        )
        evidence = guard.reconcile(
            authorization,
            application_control_eligible=True,
            now=now + timedelta(seconds=13),
        )
        duplicate = guard.reconcile(
            authorization,
            application_control_eligible=True,
            now=now + timedelta(seconds=13),
        )

        assert evidence.payload.guard_status is SafetyGuardStatus.HEALTHY
        assert evidence.payload.reason_code == "RECONCILIATION_SAFE_STOPPED"
        assert duplicate == evidence
        refreshed = guard.refresh(
            _lease(now + timedelta(seconds=14), sequence=9, epoch=5),
            application_control_eligible=True,
            now=now + timedelta(seconds=14),
        )
        assert refreshed.payload.guard_status is SafetyGuardStatus.HEALTHY
        assert refreshed.payload.reason_code == "LEASE_CURRENT_SAFE_STOPPED"


def test_reconciliation_rejects_bad_signature_and_changed_replay() -> None:
    now = datetime(2026, 7, 30, 12, 0, tzinfo=UTC)
    with tempfile.TemporaryDirectory() as temporary:
        guard = _guard(temporary)
        guard.refresh(_lease(now), application_control_eligible=True, now=now)
        guard.enforce_staleness(now=now + timedelta(seconds=11))
        guard.refresh(
            _lease(now + timedelta(seconds=12), sequence=8, epoch=4),
            application_control_eligible=True,
            now=now + timedelta(seconds=12),
        )
        authorization = _reconciliation(now + timedelta(seconds=12))
        with pytest.raises(SafetyContractError, match="signature"):
            guard.reconcile(
                replace(authorization, signature="0" * 64),
                application_control_eligible=True,
                now=now + timedelta(seconds=13),
            )
        guard.reconcile(
            authorization,
            application_control_eligible=True,
            now=now + timedelta(seconds=13),
        )
        with pytest.raises(SafetyGuardError, match="identifier was reused"):
            guard.reconcile(
                _reconciliation(
                    now + timedelta(seconds=12),
                    telemetry_digest="f" * 64,
                ),
                application_control_eligible=True,
                now=now + timedelta(seconds=13),
            )
