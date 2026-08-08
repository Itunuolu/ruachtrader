from __future__ import annotations

import pytest
from ruach_host_control_service import JobObjectError, KillOnCloseJob

_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_ACTIVE_PROCESS = 0x00000008
_DIE_ON_UNHANDLED_EXCEPTION = 0x00000400
_BREAKAWAY_OK = 0x00000800
_KILL_ON_CLOSE = 0x00002000


class FakeKernel:
    def __init__(self, flags: int | None = None) -> None:
        self.flags = (
            flags
            if flags is not None
            else _ACTIVE_PROCESS | _DIE_ON_UNHANDLED_EXCEPTION | _KILL_ON_CLOSE
        )
        self.created_name: str | None = None
        self.active_process_limit: int | None = None
        self.assigned: list[int] = []
        self.terminated: list[int] = []
        self.closed: list[int] = []

    def create_job(self, name: str) -> int:
        self.created_name = name
        return 99

    def configure_job(self, handle: int, active_process_limit: int) -> None:
        assert handle == 99
        self.active_process_limit = active_process_limit

    def query_limit_flags(self, handle: int) -> int:
        assert handle == 99
        return self.flags

    def assign_process(self, handle: int, process_handle: int) -> None:
        assert handle == 99
        self.assigned.append(process_handle)

    def terminate_job(self, handle: int, exit_code: int) -> None:
        assert handle == 99
        self.terminated.append(exit_code)

    def close_handle(self, handle: int) -> None:
        self.closed.append(handle)


def test_job_requires_kill_on_close_no_breakaway_and_one_process() -> None:
    kernel = FakeKernel()

    job = KillOnCloseJob(_DEPLOYMENT_ID, kernel=kernel)
    job.assign_process_handle(123)
    job.close()

    assert kernel.created_name == f"RuachTrader-{_DEPLOYMENT_ID}"
    assert kernel.active_process_limit == 1
    assert kernel.assigned == [123]
    assert kernel.closed == [99]


def test_breakaway_capability_is_rejected_and_handle_is_closed() -> None:
    kernel = FakeKernel(
        _ACTIVE_PROCESS | _DIE_ON_UNHANDLED_EXCEPTION | _KILL_ON_CLOSE | _BREAKAWAY_OK
    )

    with pytest.raises(JobObjectError, match="breakaway"):
        KillOnCloseJob(_DEPLOYMENT_ID, kernel=kernel)

    assert kernel.closed == [99]


def test_missing_kill_on_close_is_rejected() -> None:
    kernel = FakeKernel(_ACTIVE_PROCESS | _DIE_ON_UNHANDLED_EXCEPTION)

    with pytest.raises(JobObjectError, match="missing"):
        KillOnCloseJob(_DEPLOYMENT_ID, kernel=kernel)


def test_terminate_is_idempotent_and_closes_the_job() -> None:
    kernel = FakeKernel()
    job = KillOnCloseJob(_DEPLOYMENT_ID, kernel=kernel)

    job.terminate(exit_code=77)
    job.terminate(exit_code=77)

    assert kernel.terminated == [77]
    assert kernel.closed == [99]
