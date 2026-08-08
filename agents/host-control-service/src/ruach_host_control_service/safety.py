from __future__ import annotations

import hashlib
import hmac
import json
import re
import sqlite3
import threading
from collections.abc import Callable, Mapping
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from uuid import UUID

_LEASE_SCHEMA = "RT-SAFETY-LEASE-1"
_LEASE_ALGORITHM = "HMAC-SHA256-RT-SAFETY-LEASE-1"
_LEASE_KEY_ID = "local-safety-lease-hmac-v1"
_LEASE_DOMAIN = b"RT-SAFETY-LEASE-1\x00"
_RECONCILIATION_SCHEMA = "RT-SAFETY-RECONCILIATION-1"
_RECONCILIATION_ALGORITHM = "HMAC-SHA256-RT-SAFETY-RECONCILIATION-1"
_RECONCILIATION_KEY_ID = "local-safety-reconciliation-hmac-v1"
_RECONCILIATION_DOMAIN = b"RT-SAFETY-RECONCILIATION-1\x00"
_EVIDENCE_SCHEMA = "RT-SAFETY-EVIDENCE-1"
_EVIDENCE_ALGORITHM = "HMAC-SHA256-RT-SAFETY-EVIDENCE-1"
_EVIDENCE_KEY_ID = "local-safety-evidence-hmac-v1"
_EVIDENCE_DOMAIN = b"RT-SAFETY-EVIDENCE-1\x00"
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_NONCE = re.compile(r"^[A-Za-z0-9_-]{22,86}$")
_REASON_CODE = re.compile(r"^[A-Z][A-Z0-9_]{2,63}$")
_MAX_INTEGER = (1 << 63) - 1
_MAX_LEASE_LIFETIME = timedelta(seconds=15)
_MAX_CLOCK_SKEW = timedelta(seconds=5)
_LEASE_PAYLOAD_KEYS = frozenset(
    {
        "schemaVersion",
        "hostId",
        "terminalInstanceId",
        "deploymentId",
        "runtimeManifestDigest",
        "safetyEpoch",
        "telemetrySequence",
        "telemetryDigest",
        "capturedAt",
        "issuedAt",
        "expiresAt",
        "automatedTrading",
        "authorizedRuntimeState",
        "nonce",
    }
)
_RECONCILIATION_PAYLOAD_KEYS = frozenset(
    {
        "schemaVersion",
        "reconciliationId",
        "hostId",
        "terminalInstanceId",
        "deploymentId",
        "runtimeManifestDigest",
        "safetyEpoch",
        "telemetrySequence",
        "telemetryDigest",
        "issuedAt",
        "expiresAt",
        "nonce",
        "connected",
        "isDemo",
        "accountMode",
        "automatedTradingDisabled",
        "pendingOrderCount",
        "safetyActionsConfirmed",
        "authorizedTargetState",
    }
)
_EVIDENCE_PAYLOAD_KEYS = frozenset(
    {
        "schemaVersion",
        "hostId",
        "terminalInstanceId",
        "deploymentId",
        "runtimeManifestDigest",
        "safetyEpoch",
        "telemetrySequence",
        "telemetryDigest",
        "observedAt",
        "validUntil",
        "evidenceSequence",
        "guardStatus",
        "runtimeState",
        "automatedTradingDisabled",
        "reasonCode",
    }
)
_ENVELOPE_KEYS = frozenset(
    {
        "payload",
        "payloadDigest",
        "signatureAlgorithm",
        "signingKeyId",
        "signature",
    }
)


class SafetyContractError(ValueError):
    """Raised when signed safety material is malformed or unauthenticated."""


class SafetyGuardError(RuntimeError):
    """Raised when the durable independent guard cannot advance safely."""


class SafetyGuardStatus(StrEnum):
    HEALTHY = "HEALTHY"
    CONTAINED = "CONTAINED"
    UNSAFE = "UNSAFE"


class SafetyRuntimeState(StrEnum):
    STOPPED = "STOPPED"
    RUNNING = "RUNNING"
    UNKNOWN = "UNKNOWN"


def _canonical_bytes(value: Mapping[str, object]) -> bytes:
    return json.dumps(
        dict(value),
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("ascii")


def _timestamp(value: object, field: str) -> datetime:
    if not isinstance(value, str):
        raise SafetyContractError(f"{field} is invalid")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise SafetyContractError(f"{field} is invalid") from exc
    if parsed.tzinfo is None:
        raise SafetyContractError(f"{field} must include a timezone")
    return parsed.astimezone(UTC)


def _format_timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _uuid(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise SafetyContractError(f"{field} is invalid")
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise SafetyContractError(f"{field} is invalid") from exc


def _digest(value: object, field: str) -> str:
    if not isinstance(value, str) or not _SHA256.fullmatch(value):
        raise SafetyContractError(f"{field} is invalid")
    return value


def _integer(value: object, field: str, *, positive: bool = False) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise SafetyContractError(f"{field} is invalid")
    if value < 0 or value > _MAX_INTEGER or (positive and value == 0):
        raise SafetyContractError(f"{field} is invalid")
    return value


@dataclass(frozen=True, slots=True)
class SafetyLeasePayload:
    host_id: str
    terminal_instance_id: str
    deployment_id: str
    runtime_manifest_digest: str
    safety_epoch: int
    telemetry_sequence: int
    telemetry_digest: str
    captured_at: datetime
    issued_at: datetime
    expires_at: datetime
    automated_trading: bool
    nonce: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyLeasePayload:
        if frozenset(raw) != _LEASE_PAYLOAD_KEYS or raw.get("schemaVersion") != _LEASE_SCHEMA:
            raise SafetyContractError("Safety lease payload fields are invalid")
        if raw.get("authorizedRuntimeState") != SafetyRuntimeState.STOPPED.value:
            raise SafetyContractError("Safety lease runtime authorization is invalid")
        automated_trading = raw.get("automatedTrading")
        if not isinstance(automated_trading, bool):
            raise SafetyContractError("automatedTrading is invalid")
        nonce = raw.get("nonce")
        if not isinstance(nonce, str) or not _NONCE.fullmatch(nonce):
            raise SafetyContractError("nonce is invalid")
        return cls(
            host_id=_uuid(raw.get("hostId"), "hostId"),
            terminal_instance_id=_uuid(raw.get("terminalInstanceId"), "terminalInstanceId"),
            deployment_id=_uuid(raw.get("deploymentId"), "deploymentId"),
            runtime_manifest_digest=_digest(
                raw.get("runtimeManifestDigest"), "runtimeManifestDigest"
            ),
            safety_epoch=_integer(raw.get("safetyEpoch"), "safetyEpoch"),
            telemetry_sequence=_integer(
                raw.get("telemetrySequence"), "telemetrySequence", positive=True
            ),
            telemetry_digest=_digest(raw.get("telemetryDigest"), "telemetryDigest"),
            captured_at=_timestamp(raw.get("capturedAt"), "capturedAt"),
            issued_at=_timestamp(raw.get("issuedAt"), "issuedAt"),
            expires_at=_timestamp(raw.get("expiresAt"), "expiresAt"),
            automated_trading=automated_trading,
            nonce=nonce,
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schemaVersion": _LEASE_SCHEMA,
            "hostId": self.host_id,
            "terminalInstanceId": self.terminal_instance_id,
            "deploymentId": self.deployment_id,
            "runtimeManifestDigest": self.runtime_manifest_digest,
            "safetyEpoch": self.safety_epoch,
            "telemetrySequence": self.telemetry_sequence,
            "telemetryDigest": self.telemetry_digest,
            "capturedAt": _format_timestamp(self.captured_at),
            "issuedAt": _format_timestamp(self.issued_at),
            "expiresAt": _format_timestamp(self.expires_at),
            "automatedTrading": self.automated_trading,
            "authorizedRuntimeState": SafetyRuntimeState.STOPPED.value,
            "nonce": self.nonce,
        }


@dataclass(frozen=True, slots=True)
class SafetyLeaseEnvelope:
    payload: SafetyLeasePayload
    payload_digest: str
    signature: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyLeaseEnvelope:
        if frozenset(raw) != _ENVELOPE_KEYS:
            raise SafetyContractError("Safety lease envelope fields are invalid")
        if raw.get("signatureAlgorithm") != _LEASE_ALGORITHM:
            raise SafetyContractError("Safety lease signature algorithm is invalid")
        if raw.get("signingKeyId") != _LEASE_KEY_ID:
            raise SafetyContractError("Safety lease signing key is invalid")
        payload = raw.get("payload")
        if not isinstance(payload, dict):
            raise SafetyContractError("Safety lease payload is invalid")
        return cls(
            payload=SafetyLeasePayload.from_mapping(payload),
            payload_digest=_digest(raw.get("payloadDigest"), "payloadDigest"),
            signature=_digest(raw.get("signature"), "signature"),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "payload": self.payload.to_mapping(),
            "payloadDigest": self.payload_digest,
            "signatureAlgorithm": _LEASE_ALGORITHM,
            "signingKeyId": _LEASE_KEY_ID,
            "signature": self.signature,
        }

    def verify(self, key: bytes, expected_host_id: str, *, now: datetime) -> None:
        if len(key) < 32:
            raise SafetyContractError("Safety lease verification key is too short")
        payload_mapping = self.payload.to_mapping()
        computed_digest = hashlib.sha256(_canonical_bytes(payload_mapping)).hexdigest()
        if not hmac.compare_digest(computed_digest, self.payload_digest):
            raise SafetyContractError("Safety lease payload digest mismatch")
        signature_payload = {
            "deployment_id": self.payload.deployment_id,
            "expires_at": _format_timestamp(self.payload.expires_at),
            "host_id": self.payload.host_id,
            "issued_at": _format_timestamp(self.payload.issued_at),
            "payload_digest": self.payload_digest,
            "schema_version": _LEASE_SCHEMA,
            "signature_algorithm": _LEASE_ALGORITHM,
            "signing_key_id": _LEASE_KEY_ID,
            "terminal_instance_id": self.payload.terminal_instance_id,
        }
        expected = hmac.new(
            key,
            _LEASE_DOMAIN + _canonical_bytes(signature_payload),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, self.signature):
            raise SafetyContractError("Safety lease signature is invalid")
        if self.payload.host_id != _uuid(expected_host_id, "expectedHostId"):
            raise SafetyContractError("Safety lease host binding is invalid")
        if self.payload.expires_at <= self.payload.issued_at:
            raise SafetyContractError("Safety lease lifetime is invalid")
        if self.payload.expires_at - self.payload.issued_at > _MAX_LEASE_LIFETIME:
            raise SafetyContractError("Safety lease lifetime is too long")
        if self.payload.issued_at > now + _MAX_CLOCK_SKEW:
            raise SafetyContractError("Safety lease is not yet valid")
        if self.payload.expires_at <= now:
            raise SafetyContractError("Safety lease has expired")


@dataclass(frozen=True, slots=True)
class SafetyReconciliationPayload:
    reconciliation_id: str
    host_id: str
    terminal_instance_id: str
    deployment_id: str
    runtime_manifest_digest: str
    safety_epoch: int
    telemetry_sequence: int
    telemetry_digest: str
    issued_at: datetime
    expires_at: datetime
    nonce: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyReconciliationPayload:
        if (
            frozenset(raw) != _RECONCILIATION_PAYLOAD_KEYS
            or raw.get("schemaVersion") != _RECONCILIATION_SCHEMA
        ):
            raise SafetyContractError("Safety reconciliation payload fields are invalid")
        if (
            raw.get("connected") is not True
            or raw.get("isDemo") is not True
            or raw.get("accountMode") != "HEDGING"
            or raw.get("automatedTradingDisabled") is not True
            or raw.get("pendingOrderCount") != 0
            or raw.get("safetyActionsConfirmed") is not True
            or raw.get("authorizedTargetState") != SafetyRuntimeState.STOPPED.value
        ):
            raise SafetyContractError("Safety reconciliation safe-state claims are invalid")
        nonce = raw.get("nonce")
        if not isinstance(nonce, str) or not _NONCE.fullmatch(nonce):
            raise SafetyContractError("nonce is invalid")
        return cls(
            reconciliation_id=_uuid(raw.get("reconciliationId"), "reconciliationId"),
            host_id=_uuid(raw.get("hostId"), "hostId"),
            terminal_instance_id=_uuid(raw.get("terminalInstanceId"), "terminalInstanceId"),
            deployment_id=_uuid(raw.get("deploymentId"), "deploymentId"),
            runtime_manifest_digest=_digest(
                raw.get("runtimeManifestDigest"), "runtimeManifestDigest"
            ),
            safety_epoch=_integer(raw.get("safetyEpoch"), "safetyEpoch"),
            telemetry_sequence=_integer(
                raw.get("telemetrySequence"), "telemetrySequence", positive=True
            ),
            telemetry_digest=_digest(raw.get("telemetryDigest"), "telemetryDigest"),
            issued_at=_timestamp(raw.get("issuedAt"), "issuedAt"),
            expires_at=_timestamp(raw.get("expiresAt"), "expiresAt"),
            nonce=nonce,
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schemaVersion": _RECONCILIATION_SCHEMA,
            "reconciliationId": self.reconciliation_id,
            "hostId": self.host_id,
            "terminalInstanceId": self.terminal_instance_id,
            "deploymentId": self.deployment_id,
            "runtimeManifestDigest": self.runtime_manifest_digest,
            "safetyEpoch": self.safety_epoch,
            "telemetrySequence": self.telemetry_sequence,
            "telemetryDigest": self.telemetry_digest,
            "issuedAt": _format_timestamp(self.issued_at),
            "expiresAt": _format_timestamp(self.expires_at),
            "nonce": self.nonce,
            "connected": True,
            "isDemo": True,
            "accountMode": "HEDGING",
            "automatedTradingDisabled": True,
            "pendingOrderCount": 0,
            "safetyActionsConfirmed": True,
            "authorizedTargetState": SafetyRuntimeState.STOPPED.value,
        }


@dataclass(frozen=True, slots=True)
class SafetyReconciliationEnvelope:
    payload: SafetyReconciliationPayload
    payload_digest: str
    signature: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyReconciliationEnvelope:
        if frozenset(raw) != _ENVELOPE_KEYS:
            raise SafetyContractError("Safety reconciliation envelope fields are invalid")
        if raw.get("signatureAlgorithm") != _RECONCILIATION_ALGORITHM:
            raise SafetyContractError("Safety reconciliation signature algorithm is invalid")
        if raw.get("signingKeyId") != _RECONCILIATION_KEY_ID:
            raise SafetyContractError("Safety reconciliation signing key is invalid")
        payload = raw.get("payload")
        if not isinstance(payload, dict):
            raise SafetyContractError("Safety reconciliation payload is invalid")
        return cls(
            payload=SafetyReconciliationPayload.from_mapping(payload),
            payload_digest=_digest(raw.get("payloadDigest"), "payloadDigest"),
            signature=_digest(raw.get("signature"), "signature"),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "payload": self.payload.to_mapping(),
            "payloadDigest": self.payload_digest,
            "signatureAlgorithm": _RECONCILIATION_ALGORITHM,
            "signingKeyId": _RECONCILIATION_KEY_ID,
            "signature": self.signature,
        }

    def verify(self, key: bytes, expected_host_id: str, *, now: datetime) -> None:
        if len(key) < 32:
            raise SafetyContractError("Safety reconciliation verification key is too short")
        computed_digest = hashlib.sha256(_canonical_bytes(self.payload.to_mapping())).hexdigest()
        if not hmac.compare_digest(computed_digest, self.payload_digest):
            raise SafetyContractError("Safety reconciliation payload digest mismatch")
        signature_payload = {
            "deployment_id": self.payload.deployment_id,
            "expires_at": _format_timestamp(self.payload.expires_at),
            "host_id": self.payload.host_id,
            "issued_at": _format_timestamp(self.payload.issued_at),
            "payload_digest": self.payload_digest,
            "reconciliation_id": self.payload.reconciliation_id,
            "schema_version": _RECONCILIATION_SCHEMA,
            "signature_algorithm": _RECONCILIATION_ALGORITHM,
            "signing_key_id": _RECONCILIATION_KEY_ID,
            "terminal_instance_id": self.payload.terminal_instance_id,
        }
        expected = hmac.new(
            key,
            _RECONCILIATION_DOMAIN + _canonical_bytes(signature_payload),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, self.signature):
            raise SafetyContractError("Safety reconciliation signature is invalid")
        if self.payload.host_id != _uuid(expected_host_id, "expectedHostId"):
            raise SafetyContractError("Safety reconciliation host binding is invalid")
        if self.payload.expires_at <= self.payload.issued_at:
            raise SafetyContractError("Safety reconciliation lifetime is invalid")
        if self.payload.expires_at - self.payload.issued_at > _MAX_LEASE_LIFETIME:
            raise SafetyContractError("Safety reconciliation lifetime is too long")
        if self.payload.issued_at > now + _MAX_CLOCK_SKEW:
            raise SafetyContractError("Safety reconciliation is not yet valid")
        if self.payload.expires_at <= now:
            raise SafetyContractError("Safety reconciliation has expired")


@dataclass(frozen=True, slots=True)
class SafetyEvidencePayload:
    host_id: str
    terminal_instance_id: str
    deployment_id: str
    runtime_manifest_digest: str
    safety_epoch: int
    telemetry_sequence: int
    telemetry_digest: str
    observed_at: datetime
    valid_until: datetime
    evidence_sequence: int
    guard_status: SafetyGuardStatus
    runtime_state: SafetyRuntimeState
    automated_trading_disabled: bool
    reason_code: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyEvidencePayload:
        if frozenset(raw) != _EVIDENCE_PAYLOAD_KEYS or raw.get("schemaVersion") != _EVIDENCE_SCHEMA:
            raise SafetyContractError("Safety evidence payload fields are invalid")
        status_value = raw.get("guardStatus")
        runtime_value = raw.get("runtimeState")
        try:
            status = SafetyGuardStatus(status_value)  # type: ignore[arg-type]
            runtime_state = SafetyRuntimeState(runtime_value)  # type: ignore[arg-type]
        except ValueError as exc:
            raise SafetyContractError("Safety evidence state is invalid") from exc
        disabled = raw.get("automatedTradingDisabled")
        if not isinstance(disabled, bool):
            raise SafetyContractError("automatedTradingDisabled is invalid")
        reason_code = raw.get("reasonCode")
        if not isinstance(reason_code, str) or not _REASON_CODE.fullmatch(reason_code):
            raise SafetyContractError("reasonCode is invalid")
        return cls(
            host_id=_uuid(raw.get("hostId"), "hostId"),
            terminal_instance_id=_uuid(raw.get("terminalInstanceId"), "terminalInstanceId"),
            deployment_id=_uuid(raw.get("deploymentId"), "deploymentId"),
            runtime_manifest_digest=_digest(
                raw.get("runtimeManifestDigest"), "runtimeManifestDigest"
            ),
            safety_epoch=_integer(raw.get("safetyEpoch"), "safetyEpoch"),
            telemetry_sequence=_integer(
                raw.get("telemetrySequence"), "telemetrySequence", positive=True
            ),
            telemetry_digest=_digest(raw.get("telemetryDigest"), "telemetryDigest"),
            observed_at=_timestamp(raw.get("observedAt"), "observedAt"),
            valid_until=_timestamp(raw.get("validUntil"), "validUntil"),
            evidence_sequence=_integer(
                raw.get("evidenceSequence"), "evidenceSequence", positive=True
            ),
            guard_status=status,
            runtime_state=runtime_state,
            automated_trading_disabled=disabled,
            reason_code=reason_code,
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "schemaVersion": _EVIDENCE_SCHEMA,
            "hostId": self.host_id,
            "terminalInstanceId": self.terminal_instance_id,
            "deploymentId": self.deployment_id,
            "runtimeManifestDigest": self.runtime_manifest_digest,
            "safetyEpoch": self.safety_epoch,
            "telemetrySequence": self.telemetry_sequence,
            "telemetryDigest": self.telemetry_digest,
            "observedAt": _format_timestamp(self.observed_at),
            "validUntil": _format_timestamp(self.valid_until),
            "evidenceSequence": self.evidence_sequence,
            "guardStatus": self.guard_status.value,
            "runtimeState": self.runtime_state.value,
            "automatedTradingDisabled": self.automated_trading_disabled,
            "reasonCode": self.reason_code,
        }


@dataclass(frozen=True, slots=True)
class SafetyEvidenceEnvelope:
    payload: SafetyEvidencePayload
    payload_digest: str
    signature: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> SafetyEvidenceEnvelope:
        if frozenset(raw) != _ENVELOPE_KEYS:
            raise SafetyContractError("Safety evidence envelope fields are invalid")
        if raw.get("signatureAlgorithm") != _EVIDENCE_ALGORITHM:
            raise SafetyContractError("Safety evidence signature algorithm is invalid")
        if raw.get("signingKeyId") != _EVIDENCE_KEY_ID:
            raise SafetyContractError("Safety evidence signing key is invalid")
        payload = raw.get("payload")
        if not isinstance(payload, dict):
            raise SafetyContractError("Safety evidence payload is invalid")
        return cls(
            payload=SafetyEvidencePayload.from_mapping(payload),
            payload_digest=_digest(raw.get("payloadDigest"), "payloadDigest"),
            signature=_digest(raw.get("signature"), "signature"),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "payload": self.payload.to_mapping(),
            "payloadDigest": self.payload_digest,
            "signatureAlgorithm": _EVIDENCE_ALGORITHM,
            "signingKeyId": _EVIDENCE_KEY_ID,
            "signature": self.signature,
        }


class IndependentSafetyGuard:
    """Durably binds cloud telemetry leases to independently observed local containment."""

    def __init__(
        self,
        state_root: str,
        host_id: str,
        lease_verification_key: bytes,
        reconciliation_verification_key: bytes,
        evidence_signing_key: bytes,
        *,
        resolve_manifest: Callable[[str, str], object],
        runtime_state: Callable[[str], SafetyRuntimeState],
        contain_runtime: Callable[[str], bool],
    ) -> None:
        if (
            len(lease_verification_key) < 32
            or len(reconciliation_verification_key) < 32
            or len(evidence_signing_key) < 32
        ):
            raise SafetyGuardError("Independent safety signing keys are too short")
        root = Path(state_root).resolve()
        if root.exists() and (not root.is_dir() or root.is_symlink()):
            raise SafetyGuardError("Independent safety state root is unsafe")
        root.mkdir(parents=True, exist_ok=True)
        self._path = root / "independent-safety-guard.sqlite3"
        self._host_id = _uuid(host_id, "hostId")
        self._lease_key = lease_verification_key
        self._reconciliation_key = reconciliation_verification_key
        self._evidence_key = evidence_signing_key
        self._resolve_manifest = resolve_manifest
        self._runtime_state = runtime_state
        self._contain_runtime = contain_runtime
        self._initialize_lock = threading.Lock()
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self._path, timeout=5.0, isolation_level=None)
        connection.execute("PRAGMA busy_timeout = 5000")
        return connection

    def _initialize(self) -> None:
        with self._initialize_lock, closing(self._connect()) as connection:
            connection.executescript(
                """
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = FULL;
                CREATE TABLE IF NOT EXISTS guard_state (
                    deployment_id TEXT PRIMARY KEY,
                    terminal_instance_id TEXT NOT NULL,
                    runtime_manifest_digest TEXT NOT NULL,
                    safety_epoch INTEGER NOT NULL,
                    telemetry_sequence INTEGER NOT NULL,
                    telemetry_digest TEXT NOT NULL,
                    lease_expires_at TEXT NOT NULL,
                    evidence_sequence INTEGER NOT NULL,
                    guard_status TEXT NOT NULL,
                    evidence_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS consumed_reconciliations (
                    reconciliation_id TEXT PRIMARY KEY,
                    authorization_payload_digest TEXT NOT NULL,
                    evidence_json TEXT NOT NULL
                );
                """
            )

    def refresh(
        self,
        lease: SafetyLeaseEnvelope,
        *,
        application_control_eligible: bool,
        now: datetime | None = None,
    ) -> SafetyEvidenceEnvelope:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        lease.verify(self._lease_key, self._host_id, now=observed_at)
        payload = lease.payload
        self._resolve_manifest(payload.deployment_id, payload.runtime_manifest_digest)
        runtime_state = self._runtime_state(payload.deployment_id)
        status = SafetyGuardStatus.HEALTHY
        reason_code = "LEASE_CURRENT_SAFE_STOPPED"
        disabled = True
        latched_status = self._guard_status(payload.deployment_id)
        if latched_status is not None and latched_status is not SafetyGuardStatus.HEALTHY:
            contained = self._contain_runtime(payload.deployment_id)
            runtime_state = SafetyRuntimeState.STOPPED if contained else SafetyRuntimeState.UNKNOWN
            disabled = contained
            status = SafetyGuardStatus.CONTAINED if contained else SafetyGuardStatus.UNSAFE
            reason_code = (
                "SAFETY_RECONCILIATION_REQUIRED"
                if contained
                else "SAFETY_RECONCILIATION_UNCONFIRMED"
            )
        elif (
            not application_control_eligible
            or payload.automated_trading
            or runtime_state is not SafetyRuntimeState.STOPPED
        ):
            contained = self._contain_runtime(payload.deployment_id)
            runtime_state = SafetyRuntimeState.STOPPED if contained else SafetyRuntimeState.UNKNOWN
            disabled = contained
            status = SafetyGuardStatus.CONTAINED if contained else SafetyGuardStatus.UNSAFE
            reason_code = (
                "LOCAL_INVARIANT_CONTAINED"
                if contained
                else "LOCAL_INVARIANT_CONTAINMENT_UNCONFIRMED"
            )
        return self._advance(
            payload,
            observed_at=observed_at,
            valid_until=lease.payload.expires_at,
            status=status,
            runtime_state=runtime_state,
            automated_trading_disabled=disabled,
            reason_code=reason_code,
        )

    def reconcile(
        self,
        authorization: SafetyReconciliationEnvelope,
        *,
        application_control_eligible: bool,
        now: datetime | None = None,
    ) -> SafetyEvidenceEnvelope:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        authorization.verify(
            self._reconciliation_key,
            self._host_id,
            now=observed_at,
        )
        if not application_control_eligible:
            raise SafetyGuardError("Application control is not eligible for reconciliation")
        payload = authorization.payload
        self._resolve_manifest(payload.deployment_id, payload.runtime_manifest_digest)
        runtime_state = self._runtime_state(payload.deployment_id)
        if runtime_state is not SafetyRuntimeState.STOPPED:
            if not self._contain_runtime(payload.deployment_id):
                raise SafetyGuardError("Runtime containment could not be confirmed")
            runtime_state = SafetyRuntimeState.STOPPED
        return self._advance(
            SafetyLeasePayload(
                host_id=payload.host_id,
                terminal_instance_id=payload.terminal_instance_id,
                deployment_id=payload.deployment_id,
                runtime_manifest_digest=payload.runtime_manifest_digest,
                safety_epoch=payload.safety_epoch,
                telemetry_sequence=payload.telemetry_sequence,
                telemetry_digest=payload.telemetry_digest,
                captured_at=payload.issued_at,
                issued_at=payload.issued_at,
                expires_at=payload.expires_at,
                automated_trading=False,
                nonce=payload.nonce,
            ),
            observed_at=observed_at,
            valid_until=payload.expires_at,
            status=SafetyGuardStatus.HEALTHY,
            runtime_state=runtime_state,
            automated_trading_disabled=True,
            reason_code="RECONCILIATION_SAFE_STOPPED",
            reconciliation_id=payload.reconciliation_id,
            reconciliation_payload_digest=authorization.payload_digest,
        )

    def _guard_status(self, deployment_id: str) -> SafetyGuardStatus | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT guard_status FROM guard_state WHERE deployment_id = ?",
                (deployment_id,),
            ).fetchone()
        return SafetyGuardStatus(str(row[0])) if row is not None else None

    def enforce_staleness(
        self,
        *,
        now: datetime | None = None,
    ) -> list[SafetyEvidenceEnvelope]:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        with closing(self._connect()) as connection:
            rows = connection.execute(
                """
                SELECT evidence_json
                FROM guard_state
                WHERE guard_status = ? AND lease_expires_at <= ?
                """,
                (SafetyGuardStatus.HEALTHY.value, observed_at.isoformat()),
            ).fetchall()
        evidence: list[SafetyEvidenceEnvelope] = []
        for row in rows:
            current = SafetyEvidenceEnvelope.from_mapping(json.loads(str(row[0])))
            payload = current.payload
            contained = self._contain_runtime(payload.deployment_id)
            evidence.append(
                self._advance(
                    SafetyLeasePayload(
                        host_id=payload.host_id,
                        terminal_instance_id=payload.terminal_instance_id,
                        deployment_id=payload.deployment_id,
                        runtime_manifest_digest=payload.runtime_manifest_digest,
                        safety_epoch=payload.safety_epoch,
                        telemetry_sequence=payload.telemetry_sequence,
                        telemetry_digest=payload.telemetry_digest,
                        captured_at=payload.observed_at,
                        issued_at=payload.observed_at,
                        expires_at=observed_at + timedelta(seconds=1),
                        automated_trading=False,
                        nonce="stale_guard_evidence_nonce",
                    ),
                    observed_at=observed_at,
                    valid_until=observed_at + timedelta(seconds=1),
                    status=(SafetyGuardStatus.CONTAINED if contained else SafetyGuardStatus.UNSAFE),
                    runtime_state=(
                        SafetyRuntimeState.STOPPED if contained else SafetyRuntimeState.UNKNOWN
                    ),
                    automated_trading_disabled=contained,
                    reason_code=(
                        "SAFETY_LEASE_EXPIRED_CONTAINED"
                        if contained
                        else "SAFETY_LEASE_EXPIRED_UNCONFIRMED"
                    ),
                )
            )
        return evidence

    def _advance(
        self,
        lease: SafetyLeasePayload,
        *,
        observed_at: datetime,
        valid_until: datetime,
        status: SafetyGuardStatus,
        runtime_state: SafetyRuntimeState,
        automated_trading_disabled: bool,
        reason_code: str,
        reconciliation_id: str | None = None,
        reconciliation_payload_digest: str | None = None,
    ) -> SafetyEvidenceEnvelope:
        with closing(self._connect()) as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                if reconciliation_id is not None:
                    if reconciliation_payload_digest is None:
                        raise SafetyGuardError("Safety reconciliation payload digest is missing")
                    consumed = connection.execute(
                        """
                        SELECT authorization_payload_digest, evidence_json
                        FROM consumed_reconciliations
                        WHERE reconciliation_id = ?
                        """,
                        (reconciliation_id,),
                    ).fetchone()
                    if consumed is not None:
                        if not hmac.compare_digest(str(consumed[0]), reconciliation_payload_digest):
                            raise SafetyGuardError("Safety reconciliation identifier was reused")
                        connection.execute("COMMIT")
                        return SafetyEvidenceEnvelope.from_mapping(json.loads(str(consumed[1])))
                row = connection.execute(
                    """
                    SELECT terminal_instance_id, runtime_manifest_digest, safety_epoch,
                           telemetry_sequence, telemetry_digest, evidence_sequence,
                           guard_status
                    FROM guard_state WHERE deployment_id = ?
                    """,
                    (lease.deployment_id,),
                ).fetchone()
                sequence = 1
                if reconciliation_id is not None and row is None:
                    raise SafetyGuardError("Contained safety state is absent")
                if row is not None:
                    if str(row[0]) != lease.terminal_instance_id:
                        raise SafetyGuardError("Safety lease terminal assignment changed")
                    if str(row[1]) != lease.runtime_manifest_digest:
                        raise SafetyGuardError("Safety lease runtime manifest changed")
                    if lease.safety_epoch < int(row[2]):
                        raise SafetyGuardError("Safety lease epoch rollback was rejected")
                    if lease.telemetry_sequence < int(row[3]):
                        raise SafetyGuardError("Safety lease telemetry sequence is stale")
                    if lease.telemetry_sequence == int(row[3]) and lease.telemetry_digest != str(
                        row[4]
                    ):
                        raise SafetyGuardError("Safety lease telemetry sequence changed")
                    sequence = int(row[5]) + 1
                    previous_status = SafetyGuardStatus(str(row[6]))
                    if (
                        reconciliation_id is not None
                        and previous_status is not SafetyGuardStatus.CONTAINED
                    ):
                        raise SafetyGuardError("Safety reconciliation requires contained state")
                    if (
                        previous_status is not SafetyGuardStatus.HEALTHY
                        and status is SafetyGuardStatus.HEALTHY
                        and reconciliation_id is None
                    ):
                        status = previous_status
                        if previous_status is SafetyGuardStatus.CONTAINED:
                            runtime_state = SafetyRuntimeState.STOPPED
                            automated_trading_disabled = True
                            reason_code = "SAFETY_RECONCILIATION_REQUIRED"
                        else:
                            runtime_state = SafetyRuntimeState.UNKNOWN
                            automated_trading_disabled = False
                            reason_code = "SAFETY_RECONCILIATION_UNCONFIRMED"
                payload = SafetyEvidencePayload(
                    host_id=self._host_id,
                    terminal_instance_id=lease.terminal_instance_id,
                    deployment_id=lease.deployment_id,
                    runtime_manifest_digest=lease.runtime_manifest_digest,
                    safety_epoch=lease.safety_epoch,
                    telemetry_sequence=lease.telemetry_sequence,
                    telemetry_digest=lease.telemetry_digest,
                    observed_at=observed_at,
                    valid_until=valid_until,
                    evidence_sequence=sequence,
                    guard_status=status,
                    runtime_state=runtime_state,
                    automated_trading_disabled=automated_trading_disabled,
                    reason_code=reason_code,
                )
                envelope = self._sign(payload)
                connection.execute(
                    """
                    INSERT INTO guard_state (
                        deployment_id, terminal_instance_id, runtime_manifest_digest,
                        safety_epoch, telemetry_sequence, telemetry_digest,
                        lease_expires_at, evidence_sequence, guard_status, evidence_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(deployment_id) DO UPDATE SET
                        terminal_instance_id = excluded.terminal_instance_id,
                        runtime_manifest_digest = excluded.runtime_manifest_digest,
                        safety_epoch = MAX(guard_state.safety_epoch, excluded.safety_epoch),
                        telemetry_sequence = excluded.telemetry_sequence,
                        telemetry_digest = excluded.telemetry_digest,
                        lease_expires_at = excluded.lease_expires_at,
                        evidence_sequence = excluded.evidence_sequence,
                        guard_status = excluded.guard_status,
                        evidence_json = excluded.evidence_json
                    """,
                    (
                        lease.deployment_id,
                        lease.terminal_instance_id,
                        lease.runtime_manifest_digest,
                        lease.safety_epoch,
                        lease.telemetry_sequence,
                        lease.telemetry_digest,
                        valid_until.isoformat(),
                        sequence,
                        status.value,
                        json.dumps(envelope.to_mapping(), separators=(",", ":"), sort_keys=True),
                    ),
                )
                if reconciliation_id is not None:
                    connection.execute(
                        """
                        INSERT INTO consumed_reconciliations (
                            reconciliation_id,
                            authorization_payload_digest,
                            evidence_json
                        ) VALUES (?, ?, ?)
                        """,
                        (
                            reconciliation_id,
                            reconciliation_payload_digest,
                            json.dumps(
                                envelope.to_mapping(),
                                separators=(",", ":"),
                                sort_keys=True,
                            ),
                        ),
                    )
                connection.execute("COMMIT")
                return envelope
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise

    def _sign(self, payload: SafetyEvidencePayload) -> SafetyEvidenceEnvelope:
        payload_mapping = payload.to_mapping()
        payload_digest = hashlib.sha256(_canonical_bytes(payload_mapping)).hexdigest()
        signature_payload = {
            "deployment_id": payload.deployment_id,
            "evidence_sequence": payload.evidence_sequence,
            "host_id": payload.host_id,
            "observed_at": _format_timestamp(payload.observed_at),
            "payload_digest": payload_digest,
            "schema_version": _EVIDENCE_SCHEMA,
            "signature_algorithm": _EVIDENCE_ALGORITHM,
            "signing_key_id": _EVIDENCE_KEY_ID,
            "terminal_instance_id": payload.terminal_instance_id,
        }
        signature = hmac.new(
            self._evidence_key,
            _EVIDENCE_DOMAIN + _canonical_bytes(signature_payload),
            hashlib.sha256,
        ).hexdigest()
        return SafetyEvidenceEnvelope(payload, payload_digest, signature)
