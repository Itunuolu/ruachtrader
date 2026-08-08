from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

import pytest
from ruach_host_control_service import (
    HostControlResponse,
    HostControlResponseAuthenticator,
    HostControlResponseError,
    HostControlResponseStatus,
    HostRuntimeState,
)

_KEY = b"r" * 32
_REQUEST_ID = "a70e312e-bfd1-41d7-bcc6-a4fe2487a16c"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"


def _response() -> HostControlResponse:
    return HostControlResponse(
        request_id=_REQUEST_ID,
        deployment_id=_DEPLOYMENT_ID,
        sequence=4,
        safety_epoch=8,
        status=HostControlResponseStatus.REJECTED,
        reason_code="RUNTIME_LAUNCH_NOT_WIRED",
        runtime_state=HostRuntimeState.BLOCKED,
        application_control_eligible=False,
        server_time=datetime(2026, 7, 29, 12, 0, tzinfo=UTC),
        safety_evidence=None,
        authentication_tag="0" * 64,
    )


def test_response_is_bound_to_request_sequence_epoch_and_deployment() -> None:
    authenticator = HostControlResponseAuthenticator(_KEY)
    response = authenticator.sign(_response())

    authenticator.verify(
        response,
        expected_request_id=_REQUEST_ID,
        expected_deployment_id=_DEPLOYMENT_ID,
        expected_sequence=4,
        expected_safety_epoch=8,
    )


def test_response_content_or_binding_change_is_rejected() -> None:
    authenticator = HostControlResponseAuthenticator(_KEY)
    response = authenticator.sign(_response())

    with pytest.raises(HostControlResponseError, match="authentication"):
        authenticator.verify(
            replace(response, reason_code="HOST_CONTROL_RUNTIME_BLOCKED"),
            expected_request_id=_REQUEST_ID,
            expected_deployment_id=_DEPLOYMENT_ID,
            expected_sequence=4,
            expected_safety_epoch=8,
        )
    with pytest.raises(HostControlResponseError, match="sequence"):
        authenticator.verify(
            response,
            expected_request_id=_REQUEST_ID,
            expected_deployment_id=_DEPLOYMENT_ID,
            expected_sequence=5,
            expected_safety_epoch=8,
        )
