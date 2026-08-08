from __future__ import annotations

from dataclasses import dataclass

from ruach_host_control_service import HostRuntimeSupervisor, SafetyRuntimeState

_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"


@dataclass
class FakeRuntime:
    process_id: int | None
    stop_fails: bool = False

    def stop(self) -> None:
        if self.stop_fails:
            raise RuntimeError("stop failed")
        self.process_id = None


def test_unowned_or_stopped_runtime_is_safe_and_running_runtime_is_contained() -> None:
    supervisor = HostRuntimeSupervisor()
    assert supervisor.state(_DEPLOYMENT_ID) is SafetyRuntimeState.STOPPED
    assert supervisor.contain(_DEPLOYMENT_ID)

    runtime = FakeRuntime(process_id=42)
    supervisor.attach(_DEPLOYMENT_ID, runtime)
    assert supervisor.state(_DEPLOYMENT_ID) is SafetyRuntimeState.RUNNING
    assert supervisor.contain(_DEPLOYMENT_ID)
    assert runtime.process_id is None
    assert supervisor.state(_DEPLOYMENT_ID) is SafetyRuntimeState.STOPPED


def test_unconfirmed_job_stop_fails_closed() -> None:
    supervisor = HostRuntimeSupervisor()
    supervisor.attach(_DEPLOYMENT_ID, FakeRuntime(process_id=42, stop_fails=True))

    assert not supervisor.contain(_DEPLOYMENT_ID)
    assert supervisor.state(_DEPLOYMENT_ID) is SafetyRuntimeState.RUNNING
