from __future__ import annotations

from dataclasses import dataclass


class HostSecurityPolicyError(RuntimeError):
    """Raised when a required Windows runtime control is missing or uncertain."""


@dataclass(frozen=True, slots=True)
class HostSecurityEvidence:
    job_object_verified: bool
    application_control_enforced: bool
    application_identity_service_running: bool
    terminal_identity_is_non_admin: bool
    encrypted_instance_volume: bool
    hidden_desktop_verified: bool
    firewall_policy_enforced: bool
    dll_imports_disabled: bool
    exact_runtime_hash_verified: bool
    forbidden_runtime_surface_absent: bool


_EVIDENCE_FIELDS = (
    "job_object_verified",
    "application_control_enforced",
    "application_identity_service_running",
    "terminal_identity_is_non_admin",
    "encrypted_instance_volume",
    "hidden_desktop_verified",
    "firewall_policy_enforced",
    "dll_imports_disabled",
    "exact_runtime_hash_verified",
    "forbidden_runtime_surface_absent",
)


class HostSecurityPolicy:
    """Fail-closed admission gate for starting an untrusted EA runtime."""

    def require_launch_evidence(self, evidence: HostSecurityEvidence) -> None:
        missing = [field for field in _EVIDENCE_FIELDS if not getattr(evidence, field)]
        if missing:
            raise HostSecurityPolicyError(
                "Host security evidence is incomplete: " + ",".join(missing)
            )
