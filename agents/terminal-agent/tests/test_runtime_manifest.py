from __future__ import annotations

import base64
from pathlib import Path

from ruach_terminal_agent.__main__ import _build_runtime_manifest
from ruach_terminal_agent.config import AgentSettings
from ruach_terminal_agent.directory_manager import DeploymentDirectoryManager
from ruach_terminal_agent.provisioning import INSTALL_SUCCESS, InstallResult

_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"


def test_build_runtime_manifest_hashes_only_fixed_demo_runtime_files(tmp_path: Path) -> None:
    settings = AgentSettings.from_environment(
        {
            "MACHINE_IDENTITY_PATH": str(tmp_path / "identity"),
            "DEPLOYMENT_ROOT": str(tmp_path),
            "HOST_CONTROL_HOST_ID": "cd6546a2-26e6-4d94-91bd-1f0d3c9246be",
            "HOST_CONTROL_AUTH_KEY_BASE64": base64.b64encode(b"h" * 32).decode("ascii"),
            "HOST_CONTROL_APPLOCKER_POLICY_SHA256": "a" * 64,
        }
    )
    directory = DeploymentDirectoryManager(str(tmp_path), _DEPLOYMENT_ID)
    directory.create_isolated_directory()
    directory.terminal_executable_path.write_bytes(b"synthetic-terminal")
    expert_path = directory.experts_path / "example.ex5"
    expert_path.write_bytes(b"synthetic-ex5")
    directory.write_bootstrap_config()
    directory.write_startup_config(
        {
            "expertPath": str(expert_path),
            "symbol": "EURUSD",
            "timeframe": "H1",
            "enabled": False,
            "allowLiveTrading": False,
        }
    )
    directory.write_active_startup_config()

    manifest = _build_runtime_manifest(
        settings,
        _DEPLOYMENT_ID,
        1,
        InstallResult(
            success=True,
            ex5_path=str(expert_path),
            settings_path=None,
            status=INSTALL_SUCCESS,
            details=None,
        ),
    )

    assert manifest.deployment_id == _DEPLOYMENT_ID
    assert manifest.generation == 1
    assert manifest.expert.file_name == "example.ex5"
    assert manifest.application_control_policy_sha256 == "a" * 64
    assert str(tmp_path) not in manifest.canonical_bytes().decode("ascii")
