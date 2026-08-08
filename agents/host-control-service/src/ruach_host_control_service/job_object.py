from __future__ import annotations

import ctypes
import os
from ctypes import wintypes
from typing import Protocol
from uuid import UUID

_ERROR_ALREADY_EXISTS = 183
_JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x00000008
_JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION = 0x00000400
_JOB_OBJECT_LIMIT_BREAKAWAY_OK = 0x00000800
_JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK = 0x00001000
_JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
_JOB_OBJECT_EXTENDED_LIMIT_INFORMATION = 9
_REQUIRED_LIMIT_FLAGS = (
    _JOB_OBJECT_LIMIT_ACTIVE_PROCESS
    | _JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION
    | _JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
)
_FORBIDDEN_LIMIT_FLAGS = _JOB_OBJECT_LIMIT_BREAKAWAY_OK | _JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK


class JobObjectError(RuntimeError):
    """Raised when Windows process containment cannot be proven."""


class _IoCounters(ctypes.Structure):
    _fields_ = [
        ("ReadOperationCount", ctypes.c_ulonglong),
        ("WriteOperationCount", ctypes.c_ulonglong),
        ("OtherOperationCount", ctypes.c_ulonglong),
        ("ReadTransferCount", ctypes.c_ulonglong),
        ("WriteTransferCount", ctypes.c_ulonglong),
        ("OtherTransferCount", ctypes.c_ulonglong),
    ]


class _BasicLimitInformation(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_longlong),
        ("PerJobUserTimeLimit", ctypes.c_longlong),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class _ExtendedLimitInformation(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", _BasicLimitInformation),
        ("IoInfo", _IoCounters),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


class JobObjectKernel(Protocol):
    def create_job(self, name: str) -> int: ...

    def configure_job(self, handle: int, active_process_limit: int) -> None: ...

    def query_limit_flags(self, handle: int) -> int: ...

    def assign_process(self, handle: int, process_handle: int) -> None: ...

    def terminate_job(self, handle: int, exit_code: int) -> None: ...

    def close_handle(self, handle: int) -> None: ...


def _raise_windows_error(operation: str) -> None:
    error_code = ctypes.get_last_error()
    raise JobObjectError(f"{operation} failed with Windows error {error_code}")


class CtypesWindowsJobKernel:
    """Minimal Win32 Job Object adapter; it exposes no process-launch primitive."""

    def __init__(self) -> None:
        if os.name != "nt":
            raise JobObjectError("Windows Job Objects are unavailable on this operating system")
        self._kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self._kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        self._kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        self._kernel32.SetInformationJobObject.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
        ]
        self._kernel32.SetInformationJobObject.restype = wintypes.BOOL
        self._kernel32.QueryInformationJobObject.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.c_void_p,
        ]
        self._kernel32.QueryInformationJobObject.restype = wintypes.BOOL
        self._kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        self._kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
        self._kernel32.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
        self._kernel32.TerminateJobObject.restype = wintypes.BOOL
        self._kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        self._kernel32.CloseHandle.restype = wintypes.BOOL

    def create_job(self, name: str) -> int:
        ctypes.set_last_error(0)
        handle = self._kernel32.CreateJobObjectW(None, name)
        if not handle:
            _raise_windows_error("CreateJobObjectW")
        numeric_handle = int(handle)
        if ctypes.get_last_error() == _ERROR_ALREADY_EXISTS:
            self.close_handle(numeric_handle)
            raise JobObjectError("A containment job with this deployment identity already exists")
        return numeric_handle

    def configure_job(self, handle: int, active_process_limit: int) -> None:
        information = _ExtendedLimitInformation()
        information.BasicLimitInformation.LimitFlags = _REQUIRED_LIMIT_FLAGS
        information.BasicLimitInformation.ActiveProcessLimit = active_process_limit
        success = self._kernel32.SetInformationJobObject(
            handle,
            _JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
            ctypes.byref(information),
            ctypes.sizeof(information),
        )
        if not success:
            _raise_windows_error("SetInformationJobObject")

    def query_limit_flags(self, handle: int) -> int:
        information = _ExtendedLimitInformation()
        success = self._kernel32.QueryInformationJobObject(
            handle,
            _JOB_OBJECT_EXTENDED_LIMIT_INFORMATION,
            ctypes.byref(information),
            ctypes.sizeof(information),
            None,
        )
        if not success:
            _raise_windows_error("QueryInformationJobObject")
        return int(information.BasicLimitInformation.LimitFlags)

    def assign_process(self, handle: int, process_handle: int) -> None:
        if not self._kernel32.AssignProcessToJobObject(handle, process_handle):
            _raise_windows_error("AssignProcessToJobObject")

    def terminate_job(self, handle: int, exit_code: int) -> None:
        if not self._kernel32.TerminateJobObject(handle, exit_code):
            _raise_windows_error("TerminateJobObject")

    def close_handle(self, handle: int) -> None:
        if not self._kernel32.CloseHandle(handle):
            _raise_windows_error("CloseHandle")


class KillOnCloseJob:
    """Owns a no-breakaway, kill-on-close Windows process-containment boundary."""

    def __init__(
        self,
        deployment_id: str,
        *,
        kernel: JobObjectKernel | None = None,
        active_process_limit: int = 1,
    ) -> None:
        try:
            normalized_id = str(UUID(deployment_id))
        except ValueError as exc:
            raise JobObjectError("Deployment ID must be a UUID") from exc
        if active_process_limit != 1:
            raise JobObjectError("MVP containment requires exactly one active process")
        self._kernel = kernel or CtypesWindowsJobKernel()
        self._handle: int | None = self._kernel.create_job(f"RuachTrader-{normalized_id}")
        try:
            self._kernel.configure_job(self.handle, active_process_limit)
            flags = self._kernel.query_limit_flags(self.handle)
            if flags & _REQUIRED_LIMIT_FLAGS != _REQUIRED_LIMIT_FLAGS:
                raise JobObjectError("Containment job is missing required limit flags")
            if flags & _FORBIDDEN_LIMIT_FLAGS:
                raise JobObjectError("Containment job permits process breakaway")
        except BaseException:
            self.close()
            raise

    @property
    def handle(self) -> int:
        if self._handle is None:
            raise JobObjectError("Containment job is closed")
        return self._handle

    def assign_process_handle(self, process_handle: int) -> None:
        if isinstance(process_handle, bool) or not isinstance(process_handle, int):
            raise JobObjectError("Process handle is invalid")
        if process_handle <= 0:
            raise JobObjectError("Process handle is invalid")
        self._kernel.assign_process(self.handle, process_handle)

    def terminate(self, exit_code: int = 1) -> None:
        if self._handle is None:
            return
        try:
            self._kernel.terminate_job(self._handle, exit_code)
        finally:
            self.close()

    def close(self) -> None:
        handle = self._handle
        if handle is not None:
            self._kernel.close_handle(handle)
            self._handle = None

    def __enter__(self) -> KillOnCloseJob:
        return self

    def __exit__(self, exc_type: object, exc: object, traceback: object) -> None:
        del exc_type, exc, traceback
        self.close()
