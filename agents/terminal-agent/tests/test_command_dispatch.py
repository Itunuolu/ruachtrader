from types import SimpleNamespace
from typing import Any

from ruach_terminal_agent.__main__ import AgentRunner
from ruach_terminal_agent.provisioning import OPERATION_FAILED, CommandOutput


class _Recorder:
    """Stands in for the provisioning orchestrator and records what it is asked."""

    def __init__(self, answer: CommandOutput) -> None:
        self.answer = answer
        self.calls: list[tuple[str, tuple[Any, ...]]] = []

    def disable_automated_trading(self, deployment_id: str) -> CommandOutput:
        self.calls.append(("disable_automated_trading", (deployment_id,)))
        return self.answer

    def stop_ea(self, deployment_id: str | None = None) -> CommandOutput:
        self.calls.append(("stop_ea", (deployment_id,)))
        return self.answer


DEPLOYMENT_ID = "00000000-0000-4000-8000-000000000001"


def _command(command_type: str) -> SimpleNamespace:
    return SimpleNamespace(
        command_type=command_type,
        payload={},
        deployment_id=DEPLOYMENT_ID,
        safety_epoch=0,
        manifest_digest=None,
    )


def _runner(provisioning: _Recorder) -> AgentRunner:
    # Only the command dispatch is under test, so the runner is built without
    # its network, adapter and host-control collaborators.
    runner = AgentRunner.__new__(AgentRunner)
    runner._provisioning = provisioning  # type: ignore[attr-defined]
    return runner


def test_disable_automated_trading_is_executed_not_acknowledged() -> None:
    confirmed = CommandOutput(
        status="automation_disabled", output={"automatedTrading": False}, error_message=None
    )
    recorder = _Recorder(confirmed)

    output = _runner(recorder)._execute_command(_command("DISABLE_AUTOMATED_TRADING"))

    assert output is confirmed
    assert recorder.calls == [("disable_automated_trading", (DEPLOYMENT_ID,))]


def test_enable_automated_trading_reports_that_it_did_nothing() -> None:
    recorder = _Recorder(CommandOutput(status="stopped", output=None, error_message=None))

    output = _runner(recorder)._execute_command(_command("ENABLE_AUTOMATED_TRADING"))

    assert output.status == OPERATION_FAILED
    assert output.error_message is not None
    assert "START_EA" in output.error_message
    assert recorder.calls == []


def test_stop_ea_result_is_the_one_the_orchestrator_observed() -> None:
    unconfirmed = CommandOutput(status=OPERATION_FAILED, output=None, error_message="kept")
    recorder = _Recorder(unconfirmed)

    output = _runner(recorder)._execute_command(_command("STOP_EA"))

    assert output is unconfirmed
    assert recorder.calls == [("stop_ea", (DEPLOYMENT_ID,))]


def test_unknown_command_is_reported_as_failed() -> None:
    recorder = _Recorder(CommandOutput(status="stopped", output=None, error_message=None))

    output = _runner(recorder)._execute_command(_command("ENABLE_LIVE_TRADING"))

    assert output.status == OPERATION_FAILED
    assert recorder.calls == []
