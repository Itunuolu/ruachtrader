from types import SimpleNamespace

from ruach_simulated_terminal_agent import SIMULATION_CAPABILITY_STATUS
from ruach_simulated_terminal_agent.__main__ import SimulatedAgentRunner
from ruach_terminal_agent.config import AgentSettings


def test_simulator_is_implemented() -> None:
    assert SIMULATION_CAPABILITY_STATUS == "simulation-test-harness"


def test_simulator_reads_nested_host_registration_response(
    monkeypatch,
    tmp_path,
) -> None:
    monkeypatch.setenv("AGENT_API_TOKEN", "synthetic-agent-api-token-32-bytes-minimum")
    monkeypatch.setenv(
        "COMMAND_SIGNING_KEY",
        "synthetic-command-signing-key-32-bytes-minimum",
    )
    settings = AgentSettings.from_environment(
        {
            "DEPLOYMENT_ROOT": str(tmp_path),
            "MACHINE_IDENTITY_PATH": str(tmp_path / "identity"),
        }
    )
    runner = SimulatedAgentRunner(settings)

    class ApiStub:
        @staticmethod
        def register_host(_hostname: str, _version: str):
            return {
                "host": {"id": "11111111-1111-4111-8111-111111111111"},
                "instanceId": "22222222-2222-4222-8222-222222222222",
            }

    runner._api = ApiStub()

    assert runner._register_host() == "22222222-2222-4222-8222-222222222222"
    assert runner._host_id == "11111111-1111-4111-8111-111111111111"


def test_simulator_issues_a_binding_but_keeps_start_activation_gated(
    monkeypatch,
    tmp_path,
) -> None:
    monkeypatch.setenv("AGENT_API_TOKEN", "synthetic-agent-api-token-32-bytes-minimum")
    monkeypatch.setenv(
        "COMMAND_SIGNING_KEY",
        "synthetic-command-signing-key-32-bytes-minimum",
    )
    runner = SimulatedAgentRunner(
        AgentSettings.from_environment(
            {
                "DEPLOYMENT_ROOT": str(tmp_path),
                "MACHINE_IDENTITY_PATH": str(tmp_path / "identity"),
            }
        )
    )
    deployment_id = "11111111-1111-4111-8111-111111111111"
    installed = runner._execute_command(
        SimpleNamespace(
            command_type="INSTALL_EA",
            deployment_id=deployment_id,
            payload={"eaSha256": "a" * 64},
        )
    )
    assert installed.status == "completed"
    assert installed.output is not None

    start = runner._execute_command(
        SimpleNamespace(
            command_type="START_EA",
            deployment_id=deployment_id,
            payload={"runtimeManifestGeneration": installed.output["runtimeManifestGeneration"]},
            manifest_digest=installed.output["runtimeManifestDigest"],
        )
    )
    assert start.status == "failed"
    assert start.error_message == "TRADING_ACTIVATION_GATE_CLOSED"
