from __future__ import annotations

import hashlib
import tempfile
from pathlib import Path

import pytest
from ruach_host_control_service import (
    ContainedMt5Process,
    ContainedProcessError,
    HostSecurityEvidence,
    Mt5RuntimeFiles,
    Mt5StartupMode,
)
from ruach_host_control_service.contained_process import CreatedSuspendedProcess

_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_REQUIRED_FLAGS = 0x00000008 | 0x00000400 | 0x00002000


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _runtime(instance_root: Path) -> tuple[Path, Path]:
    deployment = instance_root / _DEPLOYMENT_ID
    executable = deployment / "terminal_data" / "terminal64.exe"
    configuration = deployment / "terminal_data" / "Config" / "startup.ini"
    executable.parent.mkdir(parents=True)
    configuration.parent.mkdir(parents=True)
    executable.write_bytes(b"signed terminal fixture")
    configuration.write_text(
        "[Common]\nKeepPrivate=0\n[Experts]\nAllowDllImport=0\nEnabled=0\n",
        encoding="utf-8",
    )
    return executable, configuration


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


class FakeJobKernel:
    def __init__(self, events: list[str], *, assign_fails: bool = False) -> None:
        self._events = events
        self._assign_fails = assign_fails

    def create_job(self, name: str) -> int:
        self._events.append("create_job")
        return 10

    def configure_job(self, handle: int, active_process_limit: int) -> None:
        self._events.append("configure_job")

    def query_limit_flags(self, handle: int) -> int:
        return _REQUIRED_FLAGS

    def assign_process(self, handle: int, process_handle: int) -> None:
        self._events.append("assign_process")
        if self._assign_fails:
            raise ContainedProcessError("assignment failed")

    def terminate_job(self, handle: int, exit_code: int) -> None:
        self._events.append("terminate_job")

    def close_handle(self, handle: int) -> None:
        self._events.append("close_job")


class FakeProcessKernel:
    def __init__(self, events: list[str]) -> None:
        self._events = events
        self.running = True
        self.arguments: tuple[str, ...] | None = None

    def create_suspended(
        self,
        executable: Path,
        arguments: tuple[str, ...],
        working_directory: Path,
    ) -> CreatedSuspendedProcess:
        self._events.append("create_suspended")
        self.arguments = arguments
        return CreatedSuspendedProcess(process_handle=20, thread_handle=21, process_id=22)

    def resume_thread(self, thread_handle: int) -> None:
        self._events.append("resume_thread")

    def terminate_process(self, process_handle: int, exit_code: int) -> None:
        self._events.append("terminate_process")
        self.running = False

    def is_process_running(self, process_handle: int) -> bool:
        return self.running

    def wait_for_exit(self, process_handle: int, timeout_milliseconds: int) -> bool:
        self._events.append("wait_for_exit")
        self.running = False
        return True

    def close_handle(self, handle: int) -> None:
        self._events.append(f"close_process_handle:{handle}")


def test_process_is_assigned_before_its_primary_thread_resumes() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        executable, configuration = _runtime(root)
        files = Mt5RuntimeFiles.validate(
            str(root),
            _DEPLOYMENT_ID,
            Mt5StartupMode.DISABLED,
            expected_terminal_sha256=_sha256(executable),
            expected_config_sha256=_sha256(configuration),
        )
        events: list[str] = []
        process_kernel = FakeProcessKernel(events)
        process = ContainedMt5Process(
            _DEPLOYMENT_ID,
            files,
            security_evidence=_evidence,
            job_kernel=FakeJobKernel(events),
            process_kernel=process_kernel,
        )

        assert process.launch() == 22
        assert events.index("assign_process") < events.index("resume_thread")
        assert process_kernel.arguments == (
            "/portable",
            f"/config:{configuration}",
        )
        assert "password" not in " ".join(process_kernel.arguments).casefold()

        process.stop()
        assert "terminate_job" in events
        assert "wait_for_exit" in events


def test_assignment_failure_terminates_suspended_process_and_closes_handles() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        executable, configuration = _runtime(root)
        files = Mt5RuntimeFiles.validate(
            str(root),
            _DEPLOYMENT_ID,
            Mt5StartupMode.DISABLED,
            expected_terminal_sha256=_sha256(executable),
            expected_config_sha256=_sha256(configuration),
        )
        events: list[str] = []

        with pytest.raises(ContainedProcessError, match="assignment"):
            ContainedMt5Process(
                _DEPLOYMENT_ID,
                files,
                security_evidence=_evidence,
                job_kernel=FakeJobKernel(events, assign_fails=True),
                process_kernel=FakeProcessKernel(events),
            ).launch()

        assert "terminate_process" in events
        assert "close_process_handle:21" in events
        assert "close_process_handle:20" in events
        assert "close_job" in events


def test_incomplete_security_evidence_blocks_before_process_creation() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        executable, configuration = _runtime(root)
        files = Mt5RuntimeFiles.validate(
            str(root),
            _DEPLOYMENT_ID,
            Mt5StartupMode.DISABLED,
            expected_terminal_sha256=_sha256(executable),
            expected_config_sha256=_sha256(configuration),
        )
        events: list[str] = []
        process = ContainedMt5Process(
            _DEPLOYMENT_ID,
            files,
            security_evidence=lambda: _evidence(application_control_enforced=False),
            job_kernel=FakeJobKernel(events),
            process_kernel=FakeProcessKernel(events),
        )

        with pytest.raises(RuntimeError, match="application_control_enforced"):
            process.launch()

        assert events == []


def test_runtime_validation_rejects_hash_mismatch_and_credentials() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        executable, configuration = _runtime(root)

        with pytest.raises(ContainedProcessError, match="executable hash"):
            Mt5RuntimeFiles.validate(
                str(root),
                _DEPLOYMENT_ID,
                Mt5StartupMode.DISABLED,
                expected_terminal_sha256="f" * 64,
                expected_config_sha256=_sha256(configuration),
            )

        configuration.write_text(
            "[Common]\nKeepPrivate=0\nPassword=secret\n[Experts]\nAllowDllImport=0\n",
            encoding="utf-8",
        )
        with pytest.raises(ContainedProcessError, match="credential"):
            Mt5RuntimeFiles.validate(
                str(root),
                _DEPLOYMENT_ID,
                Mt5StartupMode.DISABLED,
                expected_terminal_sha256=_sha256(executable),
                expected_config_sha256=_sha256(configuration),
            )


def test_runtime_validation_rejects_forbidden_compiler_or_tester() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        executable, configuration = _runtime(root)
        (executable.parent / "MetaEditor64.exe").write_bytes(b"forbidden")

        with pytest.raises(ContainedProcessError, match="forbidden"):
            Mt5RuntimeFiles.validate(
                str(root),
                _DEPLOYMENT_ID,
                Mt5StartupMode.DISABLED,
                expected_terminal_sha256=_sha256(executable),
                expected_config_sha256=_sha256(configuration),
            )
