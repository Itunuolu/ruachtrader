from __future__ import annotations

import os
import re
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol


class Mt5RuntimeError(RuntimeError):
    """Raised when a managed MT5 process cannot reach a safe postcondition."""


class _Process(Protocol):
    pid: int

    def poll(self) -> int | None: ...

    def terminate(self) -> None: ...

    def kill(self) -> None: ...

    def wait(self, timeout: float | None = None) -> int: ...


_ProcessFactory = Callable[..., _Process]
_ProcessFinder = Callable[[Path], list[_Process]]
_SECRET_CONFIG_KEY = re.compile(
    r"^\s*(?:Login|Password|CertPassword|MQL5Login|MQL5Password|ProxyLogin|ProxyPassword)\s*=",
    re.IGNORECASE | re.MULTILINE,
)
_FORBIDDEN_RUNTIME_ENTRIES = (
    "MetaEditor64.exe",
    "metatester64.exe",
    "Tester",
)


def _default_process_factory(*args: Any, **kwargs: Any) -> _Process:
    return subprocess.Popen(*args, **kwargs)  # type: ignore[return-value]


def _default_process_finder(executable: Path) -> list[_Process]:
    import psutil  # type: ignore[import-untyped,import-not-found]

    expected = os.path.normcase(os.path.realpath(executable))
    matches: list[_Process] = []
    for process in psutil.process_iter(["exe"]):
        try:
            process_executable = process.info.get("exe")
            if (
                process_executable
                and os.path.normcase(os.path.realpath(process_executable)) == expected
            ):
                matches.append(process)
        except (psutil.AccessDenied, psutil.NoSuchProcess):
            continue
    return matches


class Mt5ProcessController:
    """Owns one deployment-local MT5 process without putting secrets on its command line."""

    def __init__(
        self,
        deployment_root: str,
        *,
        process_factory: _ProcessFactory = _default_process_factory,
        process_finder: _ProcessFinder = _default_process_finder,
        stop_timeout_seconds: float = 15.0,
    ) -> None:
        self._root = Path(deployment_root).resolve()
        self._process_factory = process_factory
        self._process_finder = process_finder
        self._stop_timeout_seconds = stop_timeout_seconds
        self._process: _Process | None = None
        self._launch_identity: tuple[Path, Path] | None = None
        self._terminal_executable: Path | None = None

    @property
    def process_id(self) -> int | None:
        if self._process is not None and self._process.poll() is None:
            return self._process.pid
        matches = self._matching_processes()
        return matches[0].pid if matches else None

    @property
    def is_running(self) -> bool:
        return self.process_id is not None

    def launch(self, terminal_executable: str, config_path: str) -> int:
        executable = self._validated_path(
            terminal_executable,
            expected_name="terminal64.exe",
            label="MT5 executable",
        )
        configuration = self._validated_path(
            config_path,
            expected_suffix=".ini",
            label="MT5 startup configuration",
        )
        self._validate_configuration(configuration)
        self._validate_runtime_surface(executable)
        identity = (executable, configuration)

        if self.is_running:
            if self._launch_identity == identity:
                assert self._process is not None
                return self._process.pid
            raise Mt5RuntimeError("A different MT5 runtime is already active")

        startup_info: subprocess.STARTUPINFO | None = None
        creation_flags = 0
        if os.name == "nt":
            startup_info = subprocess.STARTUPINFO()
            startup_info.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startup_info.wShowWindow = subprocess.SW_HIDE
            creation_flags = subprocess.CREATE_NEW_PROCESS_GROUP

        process = self._process_factory(
            [
                str(executable),
                "/portable",
                f"/config:{configuration}",
            ],
            cwd=str(executable.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            shell=False,
            startupinfo=startup_info,
            creationflags=creation_flags,
        )
        self._terminal_executable = executable
        self._process = process
        self._launch_identity = identity
        if process.poll() is not None and not self._matching_processes():
            self._process = None
            self._launch_identity = None
            self._terminal_executable = None
            raise Mt5RuntimeError("MT5 exited before the runtime could be verified")
        return process.pid

    def restart(self, terminal_executable: str, config_path: str) -> int:
        self.stop()
        return self.launch(terminal_executable, config_path)

    def stop(self) -> None:
        process = self._process
        if process is not None and process.poll() is None:
            process.terminate()
        for matched_process in self._matching_processes():
            try:
                matched_process.terminate()
            except Exception:
                continue

        deadline = time.monotonic() + self._stop_timeout_seconds
        while self._matching_processes() and time.monotonic() < deadline:
            time.sleep(0.1)

        remaining = self._matching_processes()
        for matched_process in remaining:
            try:
                matched_process.kill()
            except Exception:
                continue

        deadline = time.monotonic() + self._stop_timeout_seconds
        while self._matching_processes() and time.monotonic() < deadline:
            time.sleep(0.1)
        if self._matching_processes():
            raise Mt5RuntimeError("MT5 process termination could not be confirmed")

        if process is not None and process.poll() is None:
            process.kill()
            try:
                process.wait(timeout=self._stop_timeout_seconds)
            except subprocess.TimeoutExpired as exc:
                raise Mt5RuntimeError("MT5 launcher termination could not be confirmed") from exc

        self._process = None
        self._launch_identity = None
        self._terminal_executable = None

    def verify_runtime_integrity(self) -> None:
        if self._terminal_executable is None:
            raise Mt5RuntimeError("MT5 runtime has not been launched")
        self._validate_runtime_surface(self._terminal_executable)

    def _validated_path(
        self,
        value: str,
        *,
        label: str,
        expected_name: str | None = None,
        expected_suffix: str | None = None,
    ) -> Path:
        candidate = Path(value).resolve()
        if self._root not in candidate.parents:
            raise Mt5RuntimeError(f"{label} escapes the deployment root")
        if not candidate.is_file():
            raise Mt5RuntimeError(f"{label} does not exist")
        if expected_name and candidate.name.casefold() != expected_name:
            raise Mt5RuntimeError(f"{label} has an unexpected filename")
        if expected_suffix and candidate.suffix.casefold() != expected_suffix:
            raise Mt5RuntimeError(f"{label} has an unexpected file type")
        return candidate

    def _validate_configuration(self, configuration: Path) -> None:
        try:
            content = configuration.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            raise Mt5RuntimeError("MT5 startup configuration is not valid UTF-8") from exc
        if _SECRET_CONFIG_KEY.search(content):
            raise Mt5RuntimeError("MT5 startup configuration contains credential material")
        required = ("[Common]", "KeepPrivate=0", "[Experts]", "AllowDllImport=0")
        if any(value not in content for value in required):
            raise Mt5RuntimeError("MT5 startup configuration is missing safe defaults")
        if "AllowDllImport=1" in content or "KeepPrivate=1" in content:
            raise Mt5RuntimeError("MT5 startup configuration weakens a safety setting")

    def _validate_runtime_surface(self, executable: Path) -> None:
        unexpected = [
            name for name in _FORBIDDEN_RUNTIME_ENTRIES if (executable.parent / name).exists()
        ]
        if unexpected:
            raise Mt5RuntimeError("MT5 runtime contains forbidden compiler or tester components")

    def _matching_processes(self) -> list[_Process]:
        if self._terminal_executable is None:
            return []
        return self._process_finder(self._terminal_executable)
