from __future__ import annotations

import ctypes
import json
import os
import re
import time
from collections.abc import Mapping, Sequence
from ctypes import wintypes
from typing import Protocol, cast

from .contract import HostControlRequest
from .processor import HostControlRequestProcessor
from .response import (
    HostControlResponse,
    HostControlResponseAuthenticator,
)
from .settings import HOST_CONTROL_PIPE_NAME

MAX_IPC_MESSAGE_BYTES = 16_384
_PIPE_ACCESS_DUPLEX = 0x00000003
_FILE_FLAG_FIRST_PIPE_INSTANCE = 0x00080000
_PIPE_TYPE_MESSAGE = 0x00000004
_PIPE_READMODE_MESSAGE = 0x00000002
_PIPE_WAIT = 0x00000000
_PIPE_REJECT_REMOTE_CLIENTS = 0x00000008
_PIPE_CLIENT_ACCESS = 0x00100183
_PIPE_UNLIMITED_TIMEOUT = 0
_OPEN_EXISTING = 3
_ERROR_PIPE_CONNECTED = 535
_ERROR_MORE_DATA = 234
_ERROR_INSUFFICIENT_BUFFER = 122
_ERROR_FILE_NOT_FOUND = 2
_ERROR_PIPE_BUSY = 231
_ERROR_SEM_TIMEOUT = 121
_TOKEN_QUERY = 0x0008
_TOKEN_USER = 1
_SDDL_REVISION_1 = 1
_INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
_SID = re.compile(r"^S-1-(?:\d+-){1,14}\d+$")
_PRIVILEGED_CLIENT_SIDS = frozenset({"S-1-5-18", "S-1-5-32-544"})


class HostControlPipeError(RuntimeError):
    """Raised for bounded named-pipe transport or framing failures."""


class FatalHostControlPipeError(HostControlPipeError):
    """Raised when the server cannot safely restore its privileged identity."""


class PipeConnection(Protocol):
    def read_message(self, maximum_bytes: int) -> bytes: ...

    def write_message(self, payload: bytes) -> None: ...

    def verify_client_identity(self) -> None: ...

    def close(self) -> None: ...


class PipeListener(Protocol):
    def accept(self) -> PipeConnection: ...


class _SecurityAttributes(ctypes.Structure):
    _fields_ = [
        ("nLength", wintypes.DWORD),
        ("lpSecurityDescriptor", ctypes.c_void_p),
        ("bInheritHandle", wintypes.BOOL),
    ]


class _SidAndAttributes(ctypes.Structure):
    _fields_ = [
        ("Sid", ctypes.c_void_p),
        ("Attributes", wintypes.DWORD),
    ]


class _TokenUser(ctypes.Structure):
    _fields_ = [("User", _SidAndAttributes)]


def _windows_error(operation: str) -> HostControlPipeError:
    return HostControlPipeError(f"{operation} failed with Windows error {ctypes.get_last_error()}")


def _strict_object(pairs: Sequence[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise HostControlPipeError("IPC message contains a duplicate JSON field")
        result[key] = value
    return result


def decode_request_message(payload: bytes) -> Mapping[str, object]:
    if not payload or len(payload) > MAX_IPC_MESSAGE_BYTES:
        raise HostControlPipeError("IPC request size is invalid")
    try:
        decoded = payload.decode("utf-8", errors="strict")
        parsed = json.loads(decoded, object_pairs_hook=_strict_object)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HostControlPipeError("IPC request is not valid JSON") from exc
    if not isinstance(parsed, dict):
        raise HostControlPipeError("IPC request must be a JSON object")
    return cast(dict[str, object], parsed)


def encode_request_message(request: HostControlRequest) -> bytes:
    encoded = json.dumps(
        request.to_mapping(),
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("ascii")
    if len(encoded) > MAX_IPC_MESSAGE_BYTES:
        raise HostControlPipeError("IPC request exceeds the size limit")
    return encoded


def decode_response_message(payload: bytes) -> HostControlResponse:
    if not payload or len(payload) > MAX_IPC_MESSAGE_BYTES:
        raise HostControlPipeError("IPC response size is invalid")
    try:
        decoded = payload.decode("utf-8", errors="strict")
        parsed = json.loads(decoded, object_pairs_hook=_strict_object)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HostControlPipeError("IPC response is not valid JSON") from exc
    if not isinstance(parsed, dict):
        raise HostControlPipeError("IPC response must be a JSON object")
    return HostControlResponse.from_mapping(cast(dict[str, object], parsed))


def encode_response_message(response: HostControlResponse) -> bytes:
    encoded = json.dumps(
        response.to_mapping(),
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("ascii")
    if len(encoded) > MAX_IPC_MESSAGE_BYTES:
        raise HostControlPipeError("IPC response exceeds the size limit")
    return encoded


def _pipe_sddl(service_sid: str, agent_sid: str) -> str:
    if not _SID.fullmatch(service_sid) or not _SID.fullmatch(agent_sid):
        raise HostControlPipeError("Named-pipe identity SID is invalid")
    if service_sid == agent_sid:
        raise HostControlPipeError("Named-pipe service and client identities must differ")
    if agent_sid in _PRIVILEGED_CLIENT_SIDS:
        raise HostControlPipeError("Named-pipe client identity must be non-admin")
    return (
        "D:P"
        "(A;;GA;;;SY)"
        "(A;;GA;;;BA)"
        f"(A;;GA;;;{service_sid})"
        f"(A;;0x{_PIPE_CLIENT_ACCESS:08x};;;{agent_sid})"
    )


class _WindowsPipeApi:
    def __init__(self) -> None:
        if os.name != "nt":
            raise HostControlPipeError("Windows named pipes are unavailable")
        self._kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self._advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
        self._configure_signatures()

    def _configure_signatures(self) -> None:
        self._kernel32.CreateNamedPipeW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.DWORD,
            ctypes.POINTER(_SecurityAttributes),
        ]
        self._kernel32.CreateNamedPipeW.restype = wintypes.HANDLE
        self._kernel32.ConnectNamedPipe.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        self._kernel32.ConnectNamedPipe.restype = wintypes.BOOL
        self._kernel32.DisconnectNamedPipe.argtypes = [wintypes.HANDLE]
        self._kernel32.DisconnectNamedPipe.restype = wintypes.BOOL
        self._kernel32.WaitNamedPipeW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD]
        self._kernel32.WaitNamedPipeW.restype = wintypes.BOOL
        self._kernel32.CreateFileW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            wintypes.DWORD,
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.HANDLE,
        ]
        self._kernel32.CreateFileW.restype = wintypes.HANDLE
        self._kernel32.SetNamedPipeHandleState.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(wintypes.DWORD),
            ctypes.c_void_p,
            ctypes.c_void_p,
        ]
        self._kernel32.SetNamedPipeHandleState.restype = wintypes.BOOL
        self._kernel32.ReadFile.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
            ctypes.c_void_p,
        ]
        self._kernel32.ReadFile.restype = wintypes.BOOL
        self._kernel32.WriteFile.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
            ctypes.c_void_p,
        ]
        self._kernel32.WriteFile.restype = wintypes.BOOL
        self._kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        self._kernel32.CloseHandle.restype = wintypes.BOOL
        self._kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        self._kernel32.LocalFree.restype = ctypes.c_void_p
        self._kernel32.GetCurrentThread.argtypes = []
        self._kernel32.GetCurrentThread.restype = wintypes.HANDLE

        self._advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            ctypes.POINTER(ctypes.c_void_p),
            ctypes.POINTER(wintypes.DWORD),
        ]
        self._advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype = wintypes.BOOL
        self._advapi32.ImpersonateNamedPipeClient.argtypes = [wintypes.HANDLE]
        self._advapi32.ImpersonateNamedPipeClient.restype = wintypes.BOOL
        self._advapi32.RevertToSelf.argtypes = []
        self._advapi32.RevertToSelf.restype = wintypes.BOOL
        self._advapi32.OpenThreadToken.argtypes = [
            wintypes.HANDLE,
            wintypes.DWORD,
            wintypes.BOOL,
            ctypes.POINTER(wintypes.HANDLE),
        ]
        self._advapi32.OpenThreadToken.restype = wintypes.BOOL
        self._advapi32.GetTokenInformation.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
        ]
        self._advapi32.GetTokenInformation.restype = wintypes.BOOL
        self._advapi32.ConvertSidToStringSidW.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_void_p),
        ]
        self._advapi32.ConvertSidToStringSidW.restype = wintypes.BOOL

    def create_server(self, service_sid: str, agent_sid: str) -> int:
        descriptor = ctypes.c_void_p()
        descriptor_size = wintypes.DWORD()
        if not self._advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW(
            _pipe_sddl(service_sid, agent_sid),
            _SDDL_REVISION_1,
            ctypes.byref(descriptor),
            ctypes.byref(descriptor_size),
        ):
            raise _windows_error("ConvertStringSecurityDescriptorToSecurityDescriptorW")
        attributes = _SecurityAttributes(
            nLength=ctypes.sizeof(_SecurityAttributes),
            lpSecurityDescriptor=descriptor,
            bInheritHandle=False,
        )
        try:
            handle = self._kernel32.CreateNamedPipeW(
                HOST_CONTROL_PIPE_NAME,
                _PIPE_ACCESS_DUPLEX | _FILE_FLAG_FIRST_PIPE_INSTANCE,
                (
                    _PIPE_TYPE_MESSAGE
                    | _PIPE_READMODE_MESSAGE
                    | _PIPE_WAIT
                    | _PIPE_REJECT_REMOTE_CLIENTS
                ),
                1,
                MAX_IPC_MESSAGE_BYTES,
                MAX_IPC_MESSAGE_BYTES,
                _PIPE_UNLIMITED_TIMEOUT,
                ctypes.byref(attributes),
            )
            create_error = ctypes.get_last_error()
        finally:
            self._kernel32.LocalFree(descriptor)
        numeric_handle = int(handle)
        if numeric_handle == _INVALID_HANDLE_VALUE:
            ctypes.set_last_error(create_error)
            raise _windows_error("CreateNamedPipeW")
        return numeric_handle

    def connect_server(self, handle: int) -> None:
        if self._kernel32.ConnectNamedPipe(handle, None):
            return
        if ctypes.get_last_error() != _ERROR_PIPE_CONNECTED:
            raise _windows_error("ConnectNamedPipe")

    def connect_client(self, timeout_milliseconds: int) -> int:
        deadline = time.monotonic() + (timeout_milliseconds / 1_000)
        last_error = _ERROR_FILE_NOT_FOUND
        numeric_handle: int | None = None
        while time.monotonic() < deadline:
            remaining = max(1, int((deadline - time.monotonic()) * 1_000))
            if self._kernel32.WaitNamedPipeW(HOST_CONTROL_PIPE_NAME, remaining):
                handle = self._kernel32.CreateFileW(
                    HOST_CONTROL_PIPE_NAME,
                    _PIPE_CLIENT_ACCESS,
                    0,
                    None,
                    _OPEN_EXISTING,
                    0,
                    None,
                )
                candidate = int(handle)
                if candidate != _INVALID_HANDLE_VALUE:
                    numeric_handle = candidate
                    break
                last_error = ctypes.get_last_error()
                if last_error != _ERROR_PIPE_BUSY:
                    raise _windows_error("CreateFileW")
            else:
                last_error = ctypes.get_last_error()
                if last_error not in {
                    _ERROR_FILE_NOT_FOUND,
                    _ERROR_PIPE_BUSY,
                    _ERROR_SEM_TIMEOUT,
                }:
                    raise _windows_error("WaitNamedPipeW")
            time.sleep(0.025)
        if numeric_handle is None:
            ctypes.set_last_error(last_error)
            raise _windows_error("WaitNamedPipeW")
        mode = wintypes.DWORD(_PIPE_READMODE_MESSAGE)
        if not self._kernel32.SetNamedPipeHandleState(
            numeric_handle,
            ctypes.byref(mode),
            None,
            None,
        ):
            state_error = ctypes.get_last_error()
            self.close(numeric_handle)
            ctypes.set_last_error(state_error)
            raise _windows_error("SetNamedPipeHandleState")
        return numeric_handle

    def read(self, handle: int, maximum_bytes: int) -> bytes:
        buffer = ctypes.create_string_buffer(maximum_bytes + 1)
        bytes_read = wintypes.DWORD()
        success = self._kernel32.ReadFile(
            handle,
            buffer,
            len(buffer),
            ctypes.byref(bytes_read),
            None,
        )
        if not success:
            if ctypes.get_last_error() == _ERROR_MORE_DATA:
                raise HostControlPipeError("IPC message exceeds the size limit")
            raise _windows_error("ReadFile")
        if bytes_read.value > maximum_bytes:
            raise HostControlPipeError("IPC message exceeds the size limit")
        return bytes(buffer.raw[: bytes_read.value])

    def write(self, handle: int, payload: bytes) -> None:
        if not payload or len(payload) > MAX_IPC_MESSAGE_BYTES:
            raise HostControlPipeError("IPC message size is invalid")
        buffer = ctypes.create_string_buffer(payload, len(payload))
        bytes_written = wintypes.DWORD()
        if not self._kernel32.WriteFile(
            handle,
            buffer,
            len(payload),
            ctypes.byref(bytes_written),
            None,
        ):
            raise _windows_error("WriteFile")
        if bytes_written.value != len(payload):
            raise HostControlPipeError("IPC message write was incomplete")

    def client_sid(self, handle: int) -> str:
        if not self._advapi32.ImpersonateNamedPipeClient(handle):
            raise _windows_error("ImpersonateNamedPipeClient")
        token = wintypes.HANDLE()
        try:
            if not self._advapi32.OpenThreadToken(
                self._kernel32.GetCurrentThread(),
                _TOKEN_QUERY,
                True,
                ctypes.byref(token),
            ):
                raise _windows_error("OpenThreadToken")
            required = wintypes.DWORD()
            self._advapi32.GetTokenInformation(
                token,
                _TOKEN_USER,
                None,
                0,
                ctypes.byref(required),
            )
            if ctypes.get_last_error() != _ERROR_INSUFFICIENT_BUFFER:
                raise _windows_error("GetTokenInformation")
            token_buffer = ctypes.create_string_buffer(required.value)
            if not self._advapi32.GetTokenInformation(
                token,
                _TOKEN_USER,
                token_buffer,
                len(token_buffer),
                ctypes.byref(required),
            ):
                raise _windows_error("GetTokenInformation")
            token_user = ctypes.cast(
                token_buffer,
                ctypes.POINTER(_TokenUser),
            ).contents
            sid_string = ctypes.c_void_p()
            if not self._advapi32.ConvertSidToStringSidW(
                token_user.User.Sid,
                ctypes.byref(sid_string),
            ):
                raise _windows_error("ConvertSidToStringSidW")
            try:
                return ctypes.wstring_at(sid_string)
            finally:
                self._kernel32.LocalFree(sid_string)
        finally:
            token_close_error: HostControlPipeError | None = None
            if token.value:
                try:
                    self.close(int(token.value))
                except HostControlPipeError as exc:
                    token_close_error = exc
            if not self._advapi32.RevertToSelf():
                raise FatalHostControlPipeError(
                    "Host-control service could not restore its privileged identity"
                )
            if token_close_error is not None:
                raise token_close_error

    def disconnect(self, handle: int) -> None:
        self._kernel32.DisconnectNamedPipe(handle)

    def close(self, handle: int) -> None:
        if not self._kernel32.CloseHandle(handle):
            raise _windows_error("CloseHandle")


class WindowsPipeConnection:
    def __init__(
        self,
        handle: int,
        api: _WindowsPipeApi,
        *,
        expected_client_sid: str | None,
        server_end: bool,
    ) -> None:
        self._handle: int | None = handle
        self._api = api
        self._expected_client_sid = expected_client_sid
        self._server_end = server_end

    @property
    def handle(self) -> int:
        if self._handle is None:
            raise HostControlPipeError("Named-pipe connection is closed")
        return self._handle

    def read_message(self, maximum_bytes: int) -> bytes:
        return self._api.read(self.handle, maximum_bytes)

    def write_message(self, payload: bytes) -> None:
        self._api.write(self.handle, payload)

    def verify_client_identity(self) -> None:
        if self._expected_client_sid is None:
            return
        if self._api.client_sid(self.handle) != self._expected_client_sid:
            raise HostControlPipeError("Named-pipe client identity is unauthorized")

    def close(self) -> None:
        handle, self._handle = self._handle, None
        if handle is None:
            return
        if self._server_end:
            self._api.disconnect(handle)
        self._api.close(handle)

    def __enter__(self) -> WindowsPipeConnection:
        return self

    def __exit__(self, exc_type: object, exc: object, traceback: object) -> None:
        del exc_type, exc, traceback
        self.close()


class WindowsNamedPipeListener:
    def __init__(
        self,
        service_sid: str,
        agent_sid: str,
        *,
        api: _WindowsPipeApi | None = None,
    ) -> None:
        self._service_sid = service_sid
        self._agent_sid = agent_sid
        self._api = api or _WindowsPipeApi()

    def accept(self) -> PipeConnection:
        handle = self._api.create_server(self._service_sid, self._agent_sid)
        try:
            self._api.connect_server(handle)
        except BaseException:
            self._api.close(handle)
            raise
        return WindowsPipeConnection(
            handle,
            self._api,
            expected_client_sid=self._agent_sid,
            server_end=True,
        )


class HostControlPipeServer:
    def __init__(
        self,
        listener: PipeListener,
        processor: HostControlRequestProcessor,
    ) -> None:
        self._listener = listener
        self._processor = processor

    def serve_once(self) -> HostControlResponse:
        connection = self._listener.accept()
        try:
            payload = connection.read_message(MAX_IPC_MESSAGE_BYTES)
            connection.verify_client_identity()
            request = decode_request_message(payload)
            response = self._processor.process(request)
            connection.write_message(encode_response_message(response))
            return response
        finally:
            connection.close()


class WindowsHostControlClient:
    def __init__(
        self,
        response_authenticator: HostControlResponseAuthenticator,
        *,
        api: _WindowsPipeApi | None = None,
        timeout_milliseconds: int = 5_000,
    ) -> None:
        if timeout_milliseconds < 1:
            raise HostControlPipeError("Named-pipe timeout must be positive")
        self._response_authenticator = response_authenticator
        self._api = api or _WindowsPipeApi()
        self._timeout_milliseconds = timeout_milliseconds

    def exchange(self, request: HostControlRequest) -> HostControlResponse:
        handle = self._api.connect_client(self._timeout_milliseconds)
        connection = WindowsPipeConnection(
            handle,
            self._api,
            expected_client_sid=None,
            server_end=False,
        )
        try:
            connection.write_message(encode_request_message(request))
            response = decode_response_message(connection.read_message(MAX_IPC_MESSAGE_BYTES))
            self._response_authenticator.verify(
                response,
                expected_request_id=request.request_id,
                expected_deployment_id=request.deployment_id,
                expected_sequence=request.sequence,
                expected_safety_epoch=request.safety_epoch,
            )
            return response
        finally:
            connection.close()
