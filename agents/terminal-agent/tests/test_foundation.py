from types import SimpleNamespace

import pytest
from ruach_terminal_agent import CAPABILITY_STATUS
from ruach_terminal_agent.__main__ import (
    _block_direct_uploaded_ea_start,
    _load_api_token,
    _load_command_signing_key,
)


def test_terminal_agent_has_fail_closed_host_control_client() -> None:
    assert CAPABILITY_STATUS.endswith("runtime-launch-blocked")


def test_direct_uploaded_ea_start_is_blocked() -> None:
    with pytest.raises(RuntimeError, match="host-control is not configured"):
        _block_direct_uploaded_ea_start(None)


def test_api_token_and_command_signing_key_are_separate(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: object,
) -> None:
    identity_path = str(tmp_path) + "/missing-identity"
    monkeypatch.setenv("AGENT_API_TOKEN", "synthetic-agent-api-token-32-bytes-minimum")
    monkeypatch.setenv(
        "COMMAND_SIGNING_KEY",
        "synthetic-command-signing-key-32-bytes-minimum",
    )

    settings = SimpleNamespace(machine_identity_path=identity_path)
    assert _load_api_token(settings) == "synthetic-agent-api-token-32-bytes-minimum"
    assert _load_command_signing_key() == "synthetic-command-signing-key-32-bytes-minimum"


def test_command_signing_key_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("COMMAND_SIGNING_KEY", raising=False)

    with pytest.raises(RuntimeError, match="COMMAND_SIGNING_KEY"):
        _load_command_signing_key()
