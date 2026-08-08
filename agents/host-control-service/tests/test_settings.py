from __future__ import annotations

import base64
import tempfile
from pathlib import Path

import pytest
from ruach_host_control_service import (
    HostControlConfigurationError,
    HostControlSettings,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"


def _environment(state_root: str) -> dict[str, str]:
    instance_root = Path(state_root).with_name(Path(state_root).name + "-instances")
    return {
        "HOST_CONTROL_HOST_ID": _HOST_ID,
        "HOST_CONTROL_SERVICE_SID": "S-1-5-18",
        "HOST_CONTROL_AGENT_SID": "S-1-5-21-1-2-3-1001",
        "HOST_CONTROL_AUTH_KEY_BASE64": base64.b64encode(b"s" * 32).decode("ascii"),
        "HOST_CONTROL_STATE_ROOT": state_root,
        "HOST_CONTROL_INSTANCE_ROOT": str(instance_root),
        "HOST_CONTROL_APPLOCKER_POLICY_SHA256": "a" * 64,
        "SAFETY_LEASE_SIGNING_KEY": "l" * 32,
        "SAFETY_RECONCILIATION_SIGNING_KEY": "r" * 32,
        "SAFETY_EVIDENCE_SIGNING_KEY": "e" * 32,
    }


def test_absent_ipc_configuration_keeps_transport_disabled() -> None:
    settings = HostControlSettings.from_environment({})

    assert not settings.ipc_configured
    assert settings.authentication_key is None
    assert settings.safety_lease_verification_key is None


def test_complete_configuration_is_validated_without_secret_repr() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        settings = HostControlSettings.from_environment(_environment(temporary))

        assert settings.ipc_configured
        assert settings.authentication_key == b"s" * 32
        assert settings.safety_lease_verification_key == b"l" * 32
        assert settings.safety_evidence_signing_key == b"e" * 32
        assert settings.instance_root is not None
        assert base64.b64encode(b"s" * 32).decode("ascii") not in repr(settings)


def test_partial_configuration_and_shared_identity_are_rejected() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        environment = _environment(temporary)
        del environment["HOST_CONTROL_AGENT_SID"]
        with pytest.raises(HostControlConfigurationError, match="incomplete"):
            HostControlSettings.from_environment(environment)

        environment = _environment(temporary)
        environment["HOST_CONTROL_AGENT_SID"] = environment["HOST_CONTROL_SERVICE_SID"]
        with pytest.raises(HostControlConfigurationError, match="different"):
            HostControlSettings.from_environment(environment)


def test_privileged_agent_identity_and_invalid_policy_digest_are_rejected() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        environment = _environment(temporary)
        environment["HOST_CONTROL_SERVICE_SID"] = "S-1-5-21-1-2-3-2001"
        environment["HOST_CONTROL_AGENT_SID"] = "S-1-5-18"
        with pytest.raises(HostControlConfigurationError, match="non-admin"):
            HostControlSettings.from_environment(environment)

        environment = _environment(temporary)
        environment["HOST_CONTROL_APPLOCKER_POLICY_SHA256"] = "not-a-digest"
        with pytest.raises(HostControlConfigurationError, match="APPLOCKER"):
            HostControlSettings.from_environment(environment)

        environment = _environment(temporary)
        del environment["HOST_CONTROL_APPLOCKER_POLICY_SHA256"]
        with pytest.raises(HostControlConfigurationError, match="required"):
            HostControlSettings.from_environment(environment)


def test_state_and_instance_roots_must_be_separate() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        environment = _environment(temporary)
        environment["HOST_CONTROL_INSTANCE_ROOT"] = temporary
        with pytest.raises(HostControlConfigurationError, match="separate"):
            HostControlSettings.from_environment(environment)
