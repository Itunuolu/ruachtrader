from __future__ import annotations

import hashlib
import hmac
import json
import re
from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from enum import StrEnum
from uuid import UUID

from .safety import SafetyContractError, SafetyEvidenceEnvelope

_SCHEMA_VERSION = "RT-HOST-RESULT-2"
_AUTHENTICATION_DOMAIN = b"RT-HOST-RESULT-2\x00"
_AUTHENTICATION_TAG = re.compile(r"^[0-9a-f]{64}$")
_REASON_CODE = re.compile(r"^[A-Z][A-Z0-9_]{2,63}$")
_MAX_SQLITE_INTEGER = (1 << 63) - 1
_RESPONSE_KEYS = frozenset(
    {
        "schemaVersion",
        "requestId",
        "deploymentId",
        "sequence",
        "safetyEpoch",
        "status",
        "reasonCode",
        "runtimeState",
        "applicationControlEligible",
        "serverTime",
        "safetyEvidence",
        "authenticationTag",
    }
)


class HostControlResponseError(ValueError):
    """Raised when a host-control result is malformed or unauthenticated."""


class HostControlResponseStatus(StrEnum):
    COMPLETED = "COMPLETED"
    REJECTED = "REJECTED"
    OUTCOME_UNKNOWN = "OUTCOME_UNKNOWN"


class HostRuntimeState(StrEnum):
    BLOCKED = "BLOCKED"
    RUNNING = "RUNNING"
    STOPPED = "STOPPED"
    UNKNOWN = "UNKNOWN"


def _required_uuid(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise HostControlResponseError(f"{field} is invalid")
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise HostControlResponseError(f"{field} is invalid") from exc


def _required_integer(value: object, field: str, *, positive: bool = False) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise HostControlResponseError(f"{field} is invalid")
    if value < 0 or value > _MAX_SQLITE_INTEGER or (positive and value == 0):
        raise HostControlResponseError(f"{field} is invalid")
    return value


def _required_timestamp(value: object) -> datetime:
    if not isinstance(value, str):
        raise HostControlResponseError("serverTime is invalid")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HostControlResponseError("serverTime is invalid") from exc
    if parsed.tzinfo is None:
        raise HostControlResponseError("serverTime must include a timezone")
    return parsed.astimezone(UTC)


def _format_timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


@dataclass(frozen=True, slots=True)
class HostControlResponse:
    request_id: str
    deployment_id: str
    sequence: int
    safety_epoch: int
    status: HostControlResponseStatus
    reason_code: str
    runtime_state: HostRuntimeState
    application_control_eligible: bool
    server_time: datetime
    safety_evidence: SafetyEvidenceEnvelope | None
    authentication_tag: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> HostControlResponse:
        if frozenset(raw) != _RESPONSE_KEYS:
            raise HostControlResponseError("Host-control result fields are invalid")
        if raw.get("schemaVersion") != _SCHEMA_VERSION:
            raise HostControlResponseError("Host-control result schema is unsupported")
        status_value = raw.get("status")
        runtime_state_value = raw.get("runtimeState")
        if not isinstance(status_value, str) or not isinstance(runtime_state_value, str):
            raise HostControlResponseError("Host-control result enum is invalid")
        try:
            status = HostControlResponseStatus(status_value)
            runtime_state = HostRuntimeState(runtime_state_value)
        except (TypeError, ValueError) as exc:
            raise HostControlResponseError("Host-control result enum is invalid") from exc

        reason_code = raw.get("reasonCode")
        if not isinstance(reason_code, str) or not _REASON_CODE.fullmatch(reason_code):
            raise HostControlResponseError("reasonCode is invalid")
        application_control_eligible = raw.get("applicationControlEligible")
        if not isinstance(application_control_eligible, bool):
            raise HostControlResponseError("applicationControlEligible is invalid")
        authentication_tag = raw.get("authenticationTag")
        if not isinstance(authentication_tag, str) or not _AUTHENTICATION_TAG.fullmatch(
            authentication_tag
        ):
            raise HostControlResponseError("authenticationTag is invalid")
        safety_evidence_value = raw.get("safetyEvidence")
        safety_evidence: SafetyEvidenceEnvelope | None = None
        if safety_evidence_value is not None:
            if not isinstance(safety_evidence_value, dict):
                raise HostControlResponseError("safetyEvidence is invalid")
            try:
                safety_evidence = SafetyEvidenceEnvelope.from_mapping(safety_evidence_value)
            except SafetyContractError as exc:
                raise HostControlResponseError("safetyEvidence is invalid") from exc

        return cls(
            request_id=_required_uuid(raw.get("requestId"), "requestId"),
            deployment_id=_required_uuid(raw.get("deploymentId"), "deploymentId"),
            sequence=_required_integer(raw.get("sequence"), "sequence", positive=True),
            safety_epoch=_required_integer(raw.get("safetyEpoch"), "safetyEpoch"),
            status=status,
            reason_code=reason_code,
            runtime_state=runtime_state,
            application_control_eligible=application_control_eligible,
            server_time=_required_timestamp(raw.get("serverTime")),
            safety_evidence=safety_evidence,
            authentication_tag=authentication_tag,
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "applicationControlEligible": self.application_control_eligible,
            "authenticationTag": self.authentication_tag,
            "deploymentId": self.deployment_id,
            "reasonCode": self.reason_code,
            "requestId": self.request_id,
            "runtimeState": self.runtime_state.value,
            "safetyEpoch": self.safety_epoch,
            "safetyEvidence": (
                self.safety_evidence.to_mapping() if self.safety_evidence is not None else None
            ),
            "schemaVersion": _SCHEMA_VERSION,
            "sequence": self.sequence,
            "serverTime": _format_timestamp(self.server_time),
            "status": self.status.value,
        }

    def canonical_bytes(self) -> bytes:
        payload = self.to_mapping()
        del payload["authenticationTag"]
        return json.dumps(
            payload,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("ascii")

    def with_authentication_tag(self, authentication_tag: str) -> HostControlResponse:
        if not _AUTHENTICATION_TAG.fullmatch(authentication_tag):
            raise HostControlResponseError("authenticationTag is invalid")
        return replace(self, authentication_tag=authentication_tag)


class HostControlResponseAuthenticator:
    def __init__(self, key: bytes) -> None:
        if len(key) < 32:
            raise HostControlResponseError("Host-control authentication key is too short")
        self._key = key

    def sign(self, response: HostControlResponse) -> HostControlResponse:
        tag = hmac.new(
            self._key,
            _AUTHENTICATION_DOMAIN + response.canonical_bytes(),
            hashlib.sha256,
        ).hexdigest()
        return response.with_authentication_tag(tag)

    def verify(
        self,
        response: HostControlResponse,
        *,
        expected_request_id: str,
        expected_deployment_id: str,
        expected_sequence: int,
        expected_safety_epoch: int,
    ) -> None:
        if response.request_id != _required_uuid(expected_request_id, "expectedRequestId"):
            raise HostControlResponseError("Host-control result request binding is invalid")
        if response.deployment_id != _required_uuid(
            expected_deployment_id,
            "expectedDeploymentId",
        ):
            raise HostControlResponseError("Host-control result deployment binding is invalid")
        if response.sequence != _required_integer(
            expected_sequence,
            "expectedSequence",
            positive=True,
        ):
            raise HostControlResponseError("Host-control result sequence binding is invalid")
        if response.safety_epoch != _required_integer(
            expected_safety_epoch,
            "expectedSafetyEpoch",
        ):
            raise HostControlResponseError("Host-control result safety epoch binding is invalid")
        expected = hmac.new(
            self._key,
            _AUTHENTICATION_DOMAIN + response.canonical_bytes(),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, response.authentication_tag):
            raise HostControlResponseError("Host-control result authentication failed")
