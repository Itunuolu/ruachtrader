import subprocess
import tempfile
from pathlib import Path

import pytest
from ruach_terminal_agent.mt5_runtime import Mt5ProcessController, Mt5RuntimeError


class FakeProcess:
    def __init__(self, pid: int = 4242, *, running: bool = True, hang_on_terminate: bool = False):
        self.pid = pid
        self._return_code = None if running else 1
        self._hang_on_terminate = hang_on_terminate
        self.terminated = False
        self.killed = False

    def poll(self):
        return self._return_code

    def terminate(self):
        self.terminated = True
        if not self._hang_on_terminate:
            self._return_code = 0

    def kill(self):
        self.killed = True
        self._return_code = 1

    def wait(self, timeout=None):
        if self._return_code is None:
            raise subprocess.TimeoutExpired("terminal64.exe", timeout)
        return self._return_code


def _runtime_files(root: Path) -> tuple[Path, Path]:
    executable = root / "terminal_data" / "terminal64.exe"
    config = root / "terminal_data" / "Config" / "startup.ini"
    executable.parent.mkdir(parents=True)
    config.parent.mkdir(parents=True)
    executable.write_bytes(b"signed terminal fixture")
    config.write_text(
        "[Common]\nKeepPrivate=0\n[Experts]\nAllowDllImport=0\n",
        encoding="utf-8",
    )
    return executable, config


def test_launch_uses_portable_config_without_credentials() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        captured = {}
        process = FakeProcess()

        def factory(args, **kwargs):
            captured["args"] = args
            captured["kwargs"] = kwargs
            return process

        controller = Mt5ProcessController(
            str(root),
            process_factory=factory,
            process_finder=lambda executable: [],
        )
        process_id = controller.launch(str(executable), str(config))

        assert process_id == 4242
        assert captured["args"] == [
            str(executable),
            "/portable",
            f"/config:{config}",
        ]
        command = " ".join(captured["args"]).casefold()
        assert "password" not in command
        assert "login" not in command
        assert captured["kwargs"]["shell"] is False


def test_launch_is_idempotent_for_same_runtime() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        launches = 0

        def factory(*args, **kwargs):
            nonlocal launches
            launches += 1
            return FakeProcess()

        controller = Mt5ProcessController(
            str(root),
            process_factory=factory,
            process_finder=lambda executable: [],
        )
        first = controller.launch(str(executable), str(config))
        second = controller.launch(str(executable), str(config))

        assert first == second
        assert launches == 1


def test_stop_sweeps_child_process_with_same_executable() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        launcher = FakeProcess(running=False)
        child = FakeProcess(pid=4343)

        def finder(expected_executable):
            return [child] if child.poll() is None else []

        controller = Mt5ProcessController(
            str(root),
            process_factory=lambda *args, **kwargs: launcher,
            process_finder=finder,
        )

        assert controller.launch(str(executable), str(config)) == launcher.pid
        assert controller.process_id == child.pid
        controller.stop()

        assert child.terminated
        assert not controller.is_running


def test_launch_rejects_paths_outside_deployment() -> None:
    with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as outside:
        root = Path(tmp)
        _, config = _runtime_files(root)
        executable = Path(outside) / "terminal64.exe"
        executable.write_bytes(b"outside executable")
        controller = Mt5ProcessController(
            str(root),
            process_factory=lambda *args, **kwargs: None,
            process_finder=lambda executable: [],
        )

        with pytest.raises(Mt5RuntimeError, match="escapes"):
            controller.launch(str(executable), str(config))


def test_launch_rejects_credentials_in_configuration() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        config.write_text(
            "[Common]\nKeepPrivate=0\nLogin=12345\nPassword=secret\n[Experts]\nAllowDllImport=0\n",
            encoding="utf-8",
        )
        controller = Mt5ProcessController(
            str(root),
            process_factory=lambda *args, **kwargs: FakeProcess(),
            process_finder=lambda executable: [],
        )

        with pytest.raises(Mt5RuntimeError, match="credential"):
            controller.launch(str(executable), str(config))


def test_stop_is_idempotent_and_escalates_after_timeout() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        process = FakeProcess(hang_on_terminate=True)
        controller = Mt5ProcessController(
            str(root),
            process_factory=lambda *args, **kwargs: process,
            process_finder=lambda executable: [],
            stop_timeout_seconds=0.01,
        )
        controller.launch(str(executable), str(config))

        controller.stop()
        controller.stop()

        assert process.terminated
        assert process.killed
        assert not controller.is_running


def test_launch_rejects_compiler_or_tester_components() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        executable, config = _runtime_files(root)
        (executable.parent / "MetaEditor64.exe").write_bytes(b"forbidden compiler")
        controller = Mt5ProcessController(
            str(root),
            process_factory=lambda *args, **kwargs: FakeProcess(),
            process_finder=lambda executable: [],
        )

        with pytest.raises(Mt5RuntimeError, match="forbidden"):
            controller.launch(str(executable), str(config))
