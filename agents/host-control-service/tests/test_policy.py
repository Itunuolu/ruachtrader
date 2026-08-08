import pytest
from ruach_host_control_service import (
    HostSecurityEvidence,
    HostSecurityPolicy,
    HostSecurityPolicyError,
)


def _evidence(**overrides: bool) -> HostSecurityEvidence:
    values = {
        "job_object_verified": True,
        "application_control_enforced": True,
        "application_identity_service_running": True,
        "terminal_identity_is_non_admin": True,
        "encrypted_instance_volume": True,
        "hidden_desktop_verified": True,
        "firewall_policy_enforced": True,
        "dll_imports_disabled": True,
        "exact_runtime_hash_verified": True,
        "forbidden_runtime_surface_absent": True,
        **overrides,
    }
    return HostSecurityEvidence(**values)


def test_complete_security_evidence_allows_runtime_admission() -> None:
    HostSecurityPolicy().require_launch_evidence(_evidence())


def test_missing_application_control_fails_closed() -> None:
    with pytest.raises(HostSecurityPolicyError, match="application_control_enforced"):
        HostSecurityPolicy().require_launch_evidence(_evidence(application_control_enforced=False))


def test_missing_dll_or_hash_evidence_fails_closed_without_secret_values() -> None:
    with pytest.raises(HostSecurityPolicyError) as error:
        HostSecurityPolicy().require_launch_evidence(
            _evidence(
                dll_imports_disabled=False,
                exact_runtime_hash_verified=False,
            )
        )

    assert "dll_imports_disabled" in str(error.value)
    assert "exact_runtime_hash_verified" in str(error.value)
