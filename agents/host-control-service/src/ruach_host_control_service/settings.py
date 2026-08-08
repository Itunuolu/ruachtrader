from __future__ import annotations

import base64
import binascii
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from uuid import UUID

_SID = re.compile(r"^S-1-(?:\d+-){1,14}\d+$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_IPC_KEYS = (
    "HOST_CONTROL_HOST_ID",
    "HOST_CONTROL_SERVICE_SID",
    "HOST_CONTROL_AGENT_SID",
    "HOST_CONTROL_AUTH_KEY_BASE64",
    "HOST_CONTROL_STATE_ROOT",
    "HOST_CONTROL_INSTANCE_ROOT",
    "SAFETY_LEASE_SIGNING_KEY",
    "SAFETY_RECONCILIATION_SIGNING_KEY",
    "SAFETY_EVIDENCE_SIGNING_KEY",
)
_PRIVILEGED_AGENT_SIDS = frozenset(
    {
        "S-1-5-18",
        "S-1-5-32-544",
    }
)
HOST_CONTROL_PIPE_NAME = r"\\.\pipe\RuachTraderHostControl-v1"


class HostControlConfigurationError(ValueError):
    """Raised without echoing a secret or untrusted environment value."""


@dataclass(frozen=True, slots=True)
class HostControlSettings:
    ipc_configured: bool
    host_id: str | None
    service_sid: str | None
    agent_sid: str | None
    authentication_key: bytes | None = field(repr=False)
    safety_lease_verification_key: bytes | None = field(repr=False)
    safety_reconciliation_verification_key: bytes | None = field(repr=False)
    safety_evidence_signing_key: bytes | None = field(repr=False)
    state_root: str | None
    instance_root: str | None
    expected_applocker_policy_sha256: str | None

    @classmethod
    def from_environment(
        cls,
        source: Mapping[str, str] | None = None,
    ) -> HostControlSettings:
        environment = source if source is not None else os.environ
        values = {key: environment.get(key, "").strip() for key in _IPC_KEYS}
        configured_values = [value for value in values.values() if value]
        policy_digest = (
            environment.get(
                "HOST_CONTROL_APPLOCKER_POLICY_SHA256",
                "",
            ).strip()
            or None
        )
        if policy_digest is not None and not _SHA256.fullmatch(policy_digest):
            raise HostControlConfigurationError("HOST_CONTROL_APPLOCKER_POLICY_SHA256 is invalid")
        if not configured_values:
            return cls(
                ipc_configured=False,
                host_id=None,
                service_sid=None,
                agent_sid=None,
                authentication_key=None,
                safety_lease_verification_key=None,
                safety_reconciliation_verification_key=None,
                safety_evidence_signing_key=None,
                state_root=None,
                instance_root=None,
                expected_applocker_policy_sha256=policy_digest,
            )
        if any(not values[key] for key in _IPC_KEYS):
            raise HostControlConfigurationError("Host-control IPC configuration is incomplete")
        if policy_digest is None:
            raise HostControlConfigurationError(
                "HOST_CONTROL_APPLOCKER_POLICY_SHA256 is required when IPC is configured"
            )

        try:
            host_id = str(UUID(values["HOST_CONTROL_HOST_ID"]))
        except ValueError as exc:
            raise HostControlConfigurationError("HOST_CONTROL_HOST_ID is invalid") from exc
        service_sid = values["HOST_CONTROL_SERVICE_SID"]
        agent_sid = values["HOST_CONTROL_AGENT_SID"]
        if not _SID.fullmatch(service_sid):
            raise HostControlConfigurationError("HOST_CONTROL_SERVICE_SID is invalid")
        if not _SID.fullmatch(agent_sid):
            raise HostControlConfigurationError("HOST_CONTROL_AGENT_SID is invalid")
        if service_sid == agent_sid:
            raise HostControlConfigurationError(
                "Host-control service and agent identities must be different"
            )
        if agent_sid in _PRIVILEGED_AGENT_SIDS:
            raise HostControlConfigurationError(
                "HOST_CONTROL_AGENT_SID must be a dedicated non-admin identity"
            )

        try:
            authentication_key = base64.b64decode(
                values["HOST_CONTROL_AUTH_KEY_BASE64"],
                validate=True,
            )
        except (binascii.Error, ValueError) as exc:
            raise HostControlConfigurationError("HOST_CONTROL_AUTH_KEY_BASE64 is invalid") from exc
        if not 32 <= len(authentication_key) <= 64:
            raise HostControlConfigurationError(
                "HOST_CONTROL_AUTH_KEY_BASE64 has an invalid decoded length"
            )
        safety_lease_verification_key = values["SAFETY_LEASE_SIGNING_KEY"].encode("utf-8")
        safety_reconciliation_verification_key = values["SAFETY_RECONCILIATION_SIGNING_KEY"].encode(
            "utf-8"
        )
        safety_evidence_signing_key = values["SAFETY_EVIDENCE_SIGNING_KEY"].encode("utf-8")
        if not 32 <= len(safety_lease_verification_key) <= 128:
            raise HostControlConfigurationError(
                "SAFETY_LEASE_SIGNING_KEY has an invalid encoded length"
            )
        if not 32 <= len(safety_evidence_signing_key) <= 128:
            raise HostControlConfigurationError(
                "SAFETY_EVIDENCE_SIGNING_KEY has an invalid encoded length"
            )
        if not 32 <= len(safety_reconciliation_verification_key) <= 128:
            raise HostControlConfigurationError(
                "SAFETY_RECONCILIATION_SIGNING_KEY has an invalid encoded length"
            )
        if (
            authentication_key == safety_lease_verification_key
            or authentication_key == safety_reconciliation_verification_key
            or authentication_key == safety_evidence_signing_key
            or safety_lease_verification_key == safety_reconciliation_verification_key
            or safety_lease_verification_key == safety_evidence_signing_key
            or safety_reconciliation_verification_key == safety_evidence_signing_key
        ):
            raise HostControlConfigurationError("Host-control safety keys must be distinct")

        state_root = Path(values["HOST_CONTROL_STATE_ROOT"])
        if not state_root.is_absolute():
            raise HostControlConfigurationError("HOST_CONTROL_STATE_ROOT must be absolute")
        resolved_state_root = state_root.resolve()
        if resolved_state_root.parent == resolved_state_root:
            raise HostControlConfigurationError("HOST_CONTROL_STATE_ROOT is too broad")

        instance_root = Path(values["HOST_CONTROL_INSTANCE_ROOT"])
        if not instance_root.is_absolute():
            raise HostControlConfigurationError("HOST_CONTROL_INSTANCE_ROOT must be absolute")
        resolved_instance_root = instance_root.resolve()
        if resolved_instance_root.parent == resolved_instance_root:
            raise HostControlConfigurationError("HOST_CONTROL_INSTANCE_ROOT is too broad")
        if (
            resolved_state_root == resolved_instance_root
            or resolved_state_root in resolved_instance_root.parents
            or resolved_instance_root in resolved_state_root.parents
        ):
            raise HostControlConfigurationError(
                "Host-control state and instance roots must be separate"
            )

        return cls(
            ipc_configured=True,
            host_id=host_id,
            service_sid=service_sid,
            agent_sid=agent_sid,
            authentication_key=authentication_key,
            safety_lease_verification_key=safety_lease_verification_key,
            safety_reconciliation_verification_key=(safety_reconciliation_verification_key),
            safety_evidence_signing_key=safety_evidence_signing_key,
            state_root=str(resolved_state_root),
            instance_root=str(resolved_instance_root),
            expected_applocker_policy_sha256=policy_digest,
        )
