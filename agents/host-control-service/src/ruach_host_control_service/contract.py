from __future__ import annotations

import hashlib
import hmac
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from uuid import UUID

from .manifest import RuntimeManifest, RuntimeManifestError
from .safety import (
    SafetyContractError,
    SafetyLeaseEnvelope,
    SafetyReconciliationEnvelope,
)

_SCHEMA_VERSION = "RT-HOST-4"
_MAX_REQUEST_LIFETIME = timedelta(seconds=30)
_MAX_CLOCK_SKEW = timedelta(seconds=5)
_MAX_SQLITE_INTEGER = (1 << 63) - 1
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_NONCE = re.compile(r"^[A-Za-z0-9_-]{22,86}$")
_AUTHENTICATION_TAG = re.compile(r"^[0-9a-f]{64}$")
_REQUEST_KEYS = frozenset(
    {
        "schemaVersion",
        "requestId",
        "targetHostId",
        "deploymentId",
        "operation",
        "manifestDigest",
        "runtimeManifest",
        "safetyLease",
        "safetyReconciliationAuthorization",
        "sequence",
        "safetyEpoch",
        "issuedAt",
        "expiresAt",
        "nonce",
        "authenticationTag",
    }
)


class HostControlContractError(ValueError):
    """Raised when a local host-control request is malformed or unauthenticated."""


class HostControlOperation(StrEnum):
    PUBLISH_RUNTIME_MANIFEST = "PUBLISH_RUNTIME_MANIFEST"
    REFRESH_SAFETY_LEASE = "REFRESH_SAFETY_LEASE"
    RECONCILE_SAFETY_LATCH = "RECONCILE_SAFETY_LATCH"
    START_TERMINAL = "START_TERMINAL"
    STOP_TERMINAL = "STOP_TERMINAL"
    QUERY_STATUS = "QUERY_STATUS"


def _required_string(value: object, field: str) -> str:
    if not isinstance(value, str) or not value:
        raise HostControlContractError(f"{field} is invalid")
    return value


def _required_uuid(value: object, field: str) -> str:
    candidate = _required_string(value, field)
    try:
        return str(UUID(candidate))
    except ValueError as exc:
        raise HostControlContractError(f"{field} is invalid") from exc


def _required_nonnegative_integer(value: object, field: str, *, positive: bool = False) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise HostControlContractError(f"{field} is invalid")
    if value < 0 or value > _MAX_SQLITE_INTEGER or (positive and value == 0):
        raise HostControlContractError(f"{field} is invalid")
    return value


def _required_timestamp(value: object, field: str) -> datetime:
    candidate = _required_string(value, field)
    try:
        parsed = datetime.fromisoformat(candidate.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HostControlContractError(f"{field} is invalid") from exc
    if parsed.tzinfo is None:
        raise HostControlContractError(f"{field} must include a timezone")
    return parsed.astimezone(UTC)


def _format_timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


@dataclass(frozen=True, slots=True)
class HostControlRequest:
    request_id: str
    target_host_id: str
    deployment_id: str
    operation: HostControlOperation
    manifest_digest: str
    runtime_manifest: RuntimeManifest | None
    safety_lease: SafetyLeaseEnvelope | None
    safety_reconciliation_authorization: SafetyReconciliationEnvelope | None
    sequence: int
    safety_epoch: int
    issued_at: datetime
    expires_at: datetime
    nonce: str
    authentication_tag: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> HostControlRequest:
        keys = frozenset(raw)
        if keys != _REQUEST_KEYS:
            raise HostControlContractError("Host-control request fields are invalid")
        if raw.get("schemaVersion") != _SCHEMA_VERSION:
            raise HostControlContractError("schemaVersion is unsupported")

        operation_value = _required_string(raw.get("operation"), "operation")
        try:
            operation = HostControlOperation(operation_value)
        except ValueError as exc:
            raise HostControlContractError("operation is unsupported") from exc

        manifest_digest = _required_string(raw.get("manifestDigest"), "manifestDigest")
        if not _SHA256.fullmatch(manifest_digest):
            raise HostControlContractError("manifestDigest is invalid")
        manifest_value = raw.get("runtimeManifest")
        safety_lease_value = raw.get("safetyLease")
        safety_reconciliation_value = raw.get("safetyReconciliationAuthorization")
        runtime_manifest: RuntimeManifest | None = None
        safety_lease: SafetyLeaseEnvelope | None = None
        safety_reconciliation: SafetyReconciliationEnvelope | None = None
        if operation is HostControlOperation.PUBLISH_RUNTIME_MANIFEST:
            if not isinstance(manifest_value, dict):
                raise HostControlContractError("runtimeManifest is required for publication")
            try:
                runtime_manifest = RuntimeManifest.from_mapping(manifest_value)
            except RuntimeManifestError as exc:
                raise HostControlContractError("runtimeManifest is invalid") from exc
            if runtime_manifest.deployment_id != _required_uuid(
                raw.get("deploymentId"),
                "deploymentId",
            ):
                raise HostControlContractError("runtimeManifest deployment binding is invalid")
            if not hmac.compare_digest(runtime_manifest.digest, manifest_digest):
                raise HostControlContractError("runtimeManifest digest binding is invalid")
        elif manifest_value is not None:
            raise HostControlContractError(
                "runtimeManifest is allowed only for manifest publication"
            )
        if operation is HostControlOperation.REFRESH_SAFETY_LEASE:
            if not isinstance(safety_lease_value, dict):
                raise HostControlContractError("safetyLease is required for safety refresh")
            try:
                safety_lease = SafetyLeaseEnvelope.from_mapping(safety_lease_value)
            except SafetyContractError as exc:
                raise HostControlContractError("safetyLease is invalid") from exc
            if safety_lease.payload.deployment_id != _required_uuid(
                raw.get("deploymentId"), "deploymentId"
            ) or not hmac.compare_digest(
                safety_lease.payload.runtime_manifest_digest,
                manifest_digest,
            ):
                raise HostControlContractError("safetyLease request binding is invalid")
            if safety_lease.payload.safety_epoch != _required_nonnegative_integer(
                raw.get("safetyEpoch"), "safetyEpoch"
            ):
                raise HostControlContractError("safetyLease safety epoch binding is invalid")
        elif safety_lease_value is not None:
            raise HostControlContractError("safetyLease is allowed only for safety refresh")
        if operation is HostControlOperation.RECONCILE_SAFETY_LATCH:
            if not isinstance(safety_reconciliation_value, dict):
                raise HostControlContractError(
                    "safetyReconciliationAuthorization is required for reconciliation"
                )
            try:
                safety_reconciliation = SafetyReconciliationEnvelope.from_mapping(
                    safety_reconciliation_value
                )
            except SafetyContractError as exc:
                raise HostControlContractError(
                    "safetyReconciliationAuthorization is invalid"
                ) from exc
            reconciliation_payload = safety_reconciliation.payload
            if reconciliation_payload.deployment_id != _required_uuid(
                raw.get("deploymentId"), "deploymentId"
            ) or not hmac.compare_digest(
                reconciliation_payload.runtime_manifest_digest,
                manifest_digest,
            ):
                raise HostControlContractError(
                    "safetyReconciliationAuthorization request binding is invalid"
                )
            if reconciliation_payload.safety_epoch != _required_nonnegative_integer(
                raw.get("safetyEpoch"), "safetyEpoch"
            ):
                raise HostControlContractError(
                    "safetyReconciliationAuthorization safety epoch binding is invalid"
                )
        elif safety_reconciliation_value is not None:
            raise HostControlContractError(
                "safetyReconciliationAuthorization is allowed only for reconciliation"
            )
        nonce = _required_string(raw.get("nonce"), "nonce")
        if not _NONCE.fullmatch(nonce):
            raise HostControlContractError("nonce is invalid")
        authentication_tag = _required_string(
            raw.get("authenticationTag"),
            "authenticationTag",
        )
        if not _AUTHENTICATION_TAG.fullmatch(authentication_tag):
            raise HostControlContractError("authenticationTag is invalid")

        return cls(
            request_id=_required_uuid(raw.get("requestId"), "requestId"),
            target_host_id=_required_uuid(raw.get("targetHostId"), "targetHostId"),
            deployment_id=_required_uuid(raw.get("deploymentId"), "deploymentId"),
            operation=operation,
            manifest_digest=manifest_digest,
            runtime_manifest=runtime_manifest,
            safety_lease=safety_lease,
            safety_reconciliation_authorization=safety_reconciliation,
            sequence=_required_nonnegative_integer(raw.get("sequence"), "sequence", positive=True),
            safety_epoch=_required_nonnegative_integer(raw.get("safetyEpoch"), "safetyEpoch"),
            issued_at=_required_timestamp(raw.get("issuedAt"), "issuedAt"),
            expires_at=_required_timestamp(raw.get("expiresAt"), "expiresAt"),
            nonce=nonce,
            authentication_tag=authentication_tag,
        )

    def canonical_bytes(self) -> bytes:
        payload = self.to_mapping()
        del payload["authenticationTag"]
        return json.dumps(
            payload,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("ascii")

    def to_mapping(self) -> dict[str, object]:
        return {
            "authenticationTag": self.authentication_tag,
            "deploymentId": self.deployment_id,
            "expiresAt": _format_timestamp(self.expires_at),
            "issuedAt": _format_timestamp(self.issued_at),
            "manifestDigest": self.manifest_digest,
            "nonce": self.nonce,
            "operation": self.operation.value,
            "requestId": self.request_id,
            "runtimeManifest": (
                self.runtime_manifest.to_mapping() if self.runtime_manifest is not None else None
            ),
            "safetyLease": (
                self.safety_lease.to_mapping() if self.safety_lease is not None else None
            ),
            "safetyReconciliationAuthorization": (
                self.safety_reconciliation_authorization.to_mapping()
                if self.safety_reconciliation_authorization is not None
                else None
            ),
            "safetyEpoch": self.safety_epoch,
            "schemaVersion": _SCHEMA_VERSION,
            "sequence": self.sequence,
            "targetHostId": self.target_host_id,
        }

    def with_authentication_tag(self, authentication_tag: str) -> HostControlRequest:
        if not _AUTHENTICATION_TAG.fullmatch(authentication_tag):
            raise HostControlContractError("authenticationTag is invalid")
        return replace(self, authentication_tag=authentication_tag)


class HostControlAuthenticator:
    """Authenticates a fixed-schema local request without exposing a general IPC primitive."""

    def __init__(self, key: bytes, expected_host_id: str) -> None:
        if len(key) < 32:
            raise HostControlContractError("Host-control authentication key is too short")
        self._key = key
        self._expected_host_id = _required_uuid(expected_host_id, "expectedHostId")

    def sign(self, request: HostControlRequest) -> HostControlRequest:
        tag = hmac.new(self._key, request.canonical_bytes(), hashlib.sha256).hexdigest()
        return request.with_authentication_tag(tag)

    def verify(
        self,
        request: HostControlRequest,
        *,
        now: datetime | None = None,
    ) -> None:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        if request.target_host_id != self._expected_host_id:
            raise HostControlContractError("Host-control request target is invalid")
        if request.expires_at <= request.issued_at:
            raise HostControlContractError("Host-control request lifetime is invalid")
        if request.expires_at - request.issued_at > _MAX_REQUEST_LIFETIME:
            raise HostControlContractError("Host-control request lifetime is too long")
        if request.issued_at > observed_at + _MAX_CLOCK_SKEW:
            raise HostControlContractError("Host-control request is not yet valid")
        if request.expires_at < observed_at - _MAX_CLOCK_SKEW:
            raise HostControlContractError("Host-control request has expired")

        expected = hmac.new(self._key, request.canonical_bytes(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, request.authentication_tag):
            raise HostControlContractError("Host-control request authentication failed")
