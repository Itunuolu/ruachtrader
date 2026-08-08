from __future__ import annotations

from datetime import UTC, datetime

import pytest
from ruach_host_control_service import (
    HostControlResponse,
    HostControlResponseStatus,
    HostRuntimeState,
)
from ruach_host_control_service.named_pipe import (
    HostControlPipeError,
    HostControlPipeServer,
    _pipe_sddl,
    decode_request_message,
    decode_response_message,
    encode_response_message,
)

_AGENT_SID = "S-1-5-21-1-2-3-1001"
_SERVICE_SID = "S-1-5-18"


def _response() -> HostControlResponse:
    return HostControlResponse(
        request_id="a70e312e-bfd1-41d7-bcc6-a4fe2487a16c",
        deployment_id="ea43d3c5-b49c-4a18-bc3e-d94a1445112a",
        sequence=1,
        safety_epoch=1,
        status=HostControlResponseStatus.REJECTED,
        reason_code="RUNTIME_LAUNCH_NOT_WIRED",
        runtime_state=HostRuntimeState.BLOCKED,
        application_control_eligible=False,
        server_time=datetime(2026, 7, 29, 12, 0, tzinfo=UTC),
        safety_evidence=None,
        authentication_tag="a" * 64,
    )


class FakeConnection:
    def __init__(self, payload: bytes, events: list[str], *, authorized: bool = True) -> None:
        self._payload = payload
        self._events = events
        self._authorized = authorized
        self.written: bytes | None = None

    def read_message(self, maximum_bytes: int) -> bytes:
        self._events.append("read")
        return self._payload

    def write_message(self, payload: bytes) -> None:
        self._events.append("write")
        self.written = payload

    def verify_client_identity(self) -> None:
        self._events.append("verify_identity")
        if not self._authorized:
            raise HostControlPipeError("unauthorized")

    def close(self) -> None:
        self._events.append("close")


class FakeListener:
    def __init__(self, connection: FakeConnection) -> None:
        self._connection = connection

    def accept(self) -> FakeConnection:
        return self._connection


class FakeProcessor:
    def __init__(self, response: HostControlResponse, events: list[str]) -> None:
        self._response = response
        self._events = events

    def process(self, raw):
        self._events.append("process")
        return self._response


def test_pipe_acl_does_not_grant_generic_write_to_the_agent() -> None:
    sddl = _pipe_sddl(_SERVICE_SID, _AGENT_SID)

    assert f"(A;;0x00100183;;;{_AGENT_SID})" in sddl
    assert f"(A;;GA;;;{_AGENT_SID})" not in sddl
    assert 0x00100183 & 0x00000004 == 0


def test_pipe_acl_rejects_shared_or_privileged_client_identity() -> None:
    with pytest.raises(HostControlPipeError, match="differ"):
        _pipe_sddl(_SERVICE_SID, _SERVICE_SID)
    with pytest.raises(HostControlPipeError, match="non-admin"):
        _pipe_sddl("S-1-5-21-1-2-3-2001", "S-1-5-32-544")


def test_duplicate_json_fields_and_oversize_messages_are_rejected() -> None:
    with pytest.raises(HostControlPipeError, match="duplicate"):
        decode_request_message(b'{"sequence":1,"sequence":2}')
    with pytest.raises(HostControlPipeError, match="size"):
        decode_request_message(b"x" * 16_385)


def test_identity_is_verified_before_parsing_or_processing() -> None:
    events: list[str] = []
    connection = FakeConnection(b"{}", events, authorized=False)
    server = HostControlPipeServer(
        FakeListener(connection),
        FakeProcessor(_response(), events),
    )

    with pytest.raises(HostControlPipeError, match="unauthorized"):
        server.serve_once()

    assert events == ["read", "verify_identity", "close"]


def test_server_writes_one_bounded_response_and_closes_connection() -> None:
    events: list[str] = []
    connection = FakeConnection(b"{}", events)
    response = _response()
    server = HostControlPipeServer(
        FakeListener(connection),
        FakeProcessor(response, events),
    )

    assert server.serve_once() == response
    assert connection.written is not None
    assert decode_response_message(connection.written) == response
    assert events == ["read", "verify_identity", "process", "write", "close"]
    assert encode_response_message(response) == connection.written
