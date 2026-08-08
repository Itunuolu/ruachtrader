from __future__ import annotations

import ctypes
import hashlib
import os
import re
import subprocess
from collections.abc import Callable
from ctypes import wintypes
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import NoReturn, Protocol
from uuid import UUID

from .job_object import JobObjectKernel, KillOnCloseJob
from .policy import HostSecurityEvidence, HostSecurityPolicy

_CREATE_SUSPENDED = 0x00000004
_CREATE_NEW_PROCESS_GROUP = 0x00000200
_STARTF_USESHOWWINDOW = 0x00000001
_SW_HIDE = 0
_STILL_ACTIVE = 259
_WAIT_OBJECT_0 = 0
_WAIT_TIMEOUT = 258
_INFINITE_FAILURE = 0xFFFFFFFF
_FILE_ATTRIBUTE_REPARSE_POINT = 0x00000400
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_SECRET_CONFIG_KEY = re.compile(
    r"^\s*(?:Login|Password|CertPassword|MQL5Login|MQL5Password|ProxyLogin|ProxyPassword)\s*=",
    re.IGNORECASE | re.MULTILINE,
)
_FORBIDDEN_RUNTIME_ENTRIES = (
    "MetaEditor64.exe",
    "metatester64.exe",
    "Tester",
)


class ContainedProcessError(RuntimeError):
    """Raised when an MT5 process cannot be launched inside proven containment."""


class Mt5StartupMode(StrEnum):
    BOOTSTRAP = "bootstrap.ini"
    DISABLED = "startup.ini"
    ACTIVE = "startup-active.ini"


@dataclass(frozen=True, slots=True)
class CreatedSuspendedProcess:
    process_handle: int
    thread_handle: int
    process_id: int


class SuspendedProcessKernel(Protocol):
    def create_suspended(
        self,
        executable: Path,
        arguments: tuple[str, ...],
        working_directory: Path,
    ) -> CreatedSuspendedProcess: ...

    def resume_thread(self, thread_handle: int) -> None: ...

    def terminate_process(self, process_handle: int, exit_code: int) -> None: ...

    def is_process_running(self, process_handle: int) -> bool: ...

    def wait_for_exit(self, process_handle: int, timeout_milliseconds: int) -> bool: ...

    def close_handle(self, handle: int) -> None: ...


class _StartupInfoW(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("lpReserved", wintypes.LPWSTR),
        ("lpDesktop", wintypes.LPWSTR),
        ("lpTitle", wintypes.LPWSTR),
        ("dwX", wintypes.DWORD),
        ("dwY", wintypes.DWORD),
        ("dwXSize", wintypes.DWORD),
        ("dwYSize", wintypes.DWORD),
        ("dwXCountChars", wintypes.DWORD),
        ("dwYCountChars", wintypes.DWORD),
        ("dwFillAttribute", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("wShowWindow", wintypes.WORD),
        ("cbReserved2", wintypes.WORD),
        ("lpReserved2", ctypes.POINTER(wintypes.BYTE)),
        ("hStdInput", wintypes.HANDLE),
        ("hStdOutput", wintypes.HANDLE),
        ("hStdError", wintypes.HANDLE),
    ]


class _ProcessInformation(ctypes.Structure):
    _fields_ = [
        ("hProcess", wintypes.HANDLE),
        ("hThread", wintypes.HANDLE),
        ("dwProcessId", wintypes.DWORD),
        ("dwThreadId", wintypes.DWORD),
    ]


def _raise_process_error(operation: str) -> NoReturn:
    error_code = ctypes.get_last_error()
    raise ContainedProcessError(f"{operation} failed with Windows error {error_code}")


def _numeric_handle(handle: int | None) -> int:
    if not handle:
        raise ContainedProcessError("Windows returned an invalid process handle")
    return int(handle)


class CtypesSuspendedProcessKernel:
    """Creates one exact executable suspended so it can be assigned before any code runs."""

    def __init__(self) -> None:
        if os.name != "nt":
            raise ContainedProcessError(
                "Suspended Windows process creation is unavailable on this operating system"
            )
        self._kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self._kernel32.CreateProcessW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.LPWSTR,
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.BOOL,
            wintypes.DWORD,
            ctypes.c_void_p,
            wintypes.LPCWSTR,
            ctypes.POINTER(_StartupInfoW),
            ctypes.POINTER(_ProcessInformation),
        ]
        self._kernel32.CreateProcessW.restype = wintypes.BOOL
        self._kernel32.ResumeThread.argtypes = [wintypes.HANDLE]
        self._kernel32.ResumeThread.restype = wintypes.DWORD
        self._kernel32.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
        self._kernel32.TerminateProcess.restype = wintypes.BOOL
        self._kernel32.GetExitCodeProcess.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(wintypes.DWORD),
        ]
        self._kernel32.GetExitCodeProcess.restype = wintypes.BOOL
        self._kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        self._kernel32.WaitForSingleObject.restype = wintypes.DWORD
        self._kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        self._kernel32.CloseHandle.restype = wintypes.BOOL

    def create_suspended(
        self,
        executable: Path,
        arguments: tuple[str, ...],
        working_directory: Path,
    ) -> CreatedSuspendedProcess:
        startup = _StartupInfoW()
        startup.cb = ctypes.sizeof(startup)
        startup.dwFlags = _STARTF_USESHOWWINDOW
        startup.wShowWindow = _SW_HIDE
        process = _ProcessInformation()
        command_line = subprocess.list2cmdline((str(executable), *arguments))
        mutable_command_line = ctypes.create_unicode_buffer(command_line)
        success = self._kernel32.CreateProcessW(
            str(executable),
            mutable_command_line,
            None,
            None,
            False,
            _CREATE_SUSPENDED | _CREATE_NEW_PROCESS_GROUP,
            None,
            str(working_directory),
            ctypes.byref(startup),
            ctypes.byref(process),
        )
        if not success:
            _raise_process_error("CreateProcessW")
        return CreatedSuspendedProcess(
            process_handle=_numeric_handle(process.hProcess),
            thread_handle=_numeric_handle(process.hThread),
            process_id=int(process.dwProcessId),
        )

    def resume_thread(self, thread_handle: int) -> None:
        if self._kernel32.ResumeThread(thread_handle) == _INFINITE_FAILURE:
            _raise_process_error("ResumeThread")

    def terminate_process(self, process_handle: int, exit_code: int) -> None:
        if not self._kernel32.TerminateProcess(process_handle, exit_code):
            _raise_process_error("TerminateProcess")

    def is_process_running(self, process_handle: int) -> bool:
        exit_code = wintypes.DWORD()
        if not self._kernel32.GetExitCodeProcess(process_handle, ctypes.byref(exit_code)):
            _raise_process_error("GetExitCodeProcess")
        return int(exit_code.value) == _STILL_ACTIVE

    def wait_for_exit(self, process_handle: int, timeout_milliseconds: int) -> bool:
        result = int(self._kernel32.WaitForSingleObject(process_handle, timeout_milliseconds))
        if result == _WAIT_OBJECT_0:
            return True
        if result == _WAIT_TIMEOUT:
            return False
        _raise_process_error("WaitForSingleObject")

    def close_handle(self, handle: int) -> None:
        if not self._kernel32.CloseHandle(handle):
            _raise_process_error("CloseHandle")


def _sha256_of(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(65_536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def _is_reparse_point(path: Path) -> bool:
    attributes = getattr(path.stat(follow_symlinks=False), "st_file_attributes", 0)
    return bool(attributes & _FILE_ATTRIBUTE_REPARSE_POINT)


@dataclass(frozen=True, slots=True)
class Mt5RuntimeFiles:
    deployment_root: Path
    executable: Path
    configuration: Path

    @classmethod
    def validate(
        cls,
        instance_root: str,
        deployment_id: str,
        startup_mode: Mt5StartupMode,
        *,
        expected_terminal_sha256: str,
        expected_config_sha256: str,
    ) -> Mt5RuntimeFiles:
        try:
            normalized_id = str(UUID(deployment_id))
        except ValueError as exc:
            raise ContainedProcessError("Deployment ID must be a UUID") from exc
        if not _SHA256.fullmatch(expected_terminal_sha256):
            raise ContainedProcessError("Expected terminal SHA-256 is invalid")
        if not _SHA256.fullmatch(expected_config_sha256):
            raise ContainedProcessError("Expected configuration SHA-256 is invalid")

        configured_root_candidate = Path(instance_root)
        deployment_root_candidate = configured_root_candidate / normalized_id
        executable_candidate = deployment_root_candidate / "terminal_data" / "terminal64.exe"
        configuration_candidate = (
            deployment_root_candidate / "terminal_data" / "Config" / startup_mode.value
        )
        raw_paths = (
            configured_root_candidate,
            deployment_root_candidate,
            executable_candidate.parent,
            executable_candidate,
            configuration_candidate,
        )
        if any(
            not path.exists() or path.is_symlink() or _is_reparse_point(path) for path in raw_paths
        ):
            raise ContainedProcessError("MT5 runtime contains a missing or redirected path")

        configured_root = configured_root_candidate.resolve()
        deployment_root = deployment_root_candidate.resolve()
        if configured_root not in deployment_root.parents:
            raise ContainedProcessError("Deployment root escapes the configured instance root")
        executable = executable_candidate.resolve()
        configuration = configuration_candidate.resolve()
        if (
            deployment_root not in executable.parents
            or deployment_root not in configuration.parents
        ):
            raise ContainedProcessError("MT5 runtime paths escape the deployment root")

        if not deployment_root.is_dir() or not executable.is_file() or not configuration.is_file():
            raise ContainedProcessError("MT5 runtime layout is invalid")
        if executable.name.casefold() != "terminal64.exe":
            raise ContainedProcessError("MT5 executable filename is invalid")
        if _sha256_of(executable) != expected_terminal_sha256:
            raise ContainedProcessError("MT5 executable hash does not match the manifest")
        if _sha256_of(configuration) != expected_config_sha256:
            raise ContainedProcessError("MT5 configuration hash does not match the manifest")

        unexpected = [
            name for name in _FORBIDDEN_RUNTIME_ENTRIES if (executable.parent / name).exists()
        ]
        if unexpected:
            raise ContainedProcessError(
                "MT5 runtime contains a forbidden compiler or tester component"
            )
        try:
            config_content = configuration.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            raise ContainedProcessError("MT5 startup configuration is not valid UTF-8") from exc
        required = ("[Common]", "KeepPrivate=0", "[Experts]", "AllowDllImport=0")
        if any(value not in config_content for value in required):
            raise ContainedProcessError("MT5 startup configuration is missing safe defaults")
        if _SECRET_CONFIG_KEY.search(config_content):
            raise ContainedProcessError("MT5 startup configuration contains credential material")
        if "AllowDllImport=1" in config_content or "KeepPrivate=1" in config_content:
            raise ContainedProcessError("MT5 startup configuration weakens a safety setting")

        return cls(
            deployment_root=deployment_root,
            executable=executable,
            configuration=configuration,
        )


class ContainedMt5Process:
    """Starts an exact manifest-bound MT5 binary suspended, then assigns it to the job."""

    def __init__(
        self,
        deployment_id: str,
        files: Mt5RuntimeFiles,
        *,
        security_evidence: Callable[[], HostSecurityEvidence],
        job_kernel: JobObjectKernel | None = None,
        process_kernel: SuspendedProcessKernel | None = None,
        stop_timeout_milliseconds: int = 15_000,
    ) -> None:
        if stop_timeout_milliseconds < 1:
            raise ContainedProcessError("Stop timeout must be positive")
        self._deployment_id = deployment_id
        self._files = files
        self._security_evidence = security_evidence
        self._job_kernel = job_kernel
        self._process_kernel = process_kernel or CtypesSuspendedProcessKernel()
        self._stop_timeout_milliseconds = stop_timeout_milliseconds
        self._job: KillOnCloseJob | None = None
        self._process_handle: int | None = None
        self._process_id: int | None = None

    @property
    def process_id(self) -> int | None:
        if self._process_handle is None:
            return None
        if not self._process_kernel.is_process_running(self._process_handle):
            return None
        return self._process_id

    def launch(self) -> int:
        HostSecurityPolicy().require_launch_evidence(self._security_evidence())
        if self.process_id is not None:
            assert self._process_id is not None
            return self._process_id
        if self._process_handle is not None:
            self._process_kernel.close_handle(self._process_handle)
            self._process_handle = None
            self._process_id = None

        job = KillOnCloseJob(self._deployment_id, kernel=self._job_kernel)
        process: CreatedSuspendedProcess | None = None
        thread_handle_open = False
        try:
            process = self._process_kernel.create_suspended(
                self._files.executable,
                (
                    "/portable",
                    f"/config:{self._files.configuration}",
                ),
                self._files.executable.parent,
            )
            thread_handle_open = True
            job.assign_process_handle(process.process_handle)
            self._process_kernel.resume_thread(process.thread_handle)
            self._process_kernel.close_handle(process.thread_handle)
            thread_handle_open = False
        except BaseException:
            if process is not None:
                try:
                    self._process_kernel.terminate_process(process.process_handle, 1)
                except ContainedProcessError:
                    pass
                if thread_handle_open:
                    try:
                        self._process_kernel.close_handle(process.thread_handle)
                    except ContainedProcessError:
                        pass
                try:
                    self._process_kernel.close_handle(process.process_handle)
                except ContainedProcessError:
                    pass
            job.close()
            raise

        self._job = job
        self._process_handle = process.process_handle
        self._process_id = process.process_id
        return process.process_id

    def stop(self) -> None:
        job, self._job = self._job, None
        process_handle, self._process_handle = self._process_handle, None
        self._process_id = None
        termination_error: BaseException | None = None
        if job is not None:
            try:
                job.terminate()
            except BaseException as exc:
                termination_error = exc
        if process_handle is not None:
            try:
                exited = self._process_kernel.wait_for_exit(
                    process_handle,
                    self._stop_timeout_milliseconds,
                )
                if not exited and termination_error is None:
                    termination_error = ContainedProcessError(
                        "Contained MT5 process termination was not confirmed"
                    )
            except BaseException as exc:
                if termination_error is None:
                    termination_error = exc
            finally:
                self._process_kernel.close_handle(process_handle)
        if termination_error is not None:
            raise termination_error

    def close(self) -> None:
        self.stop()

    def __enter__(self) -> ContainedMt5Process:
        return self

    def __exit__(self, exc_type: object, exc: object, traceback: object) -> None:
        del exc_type, exc, traceback
        self.close()
