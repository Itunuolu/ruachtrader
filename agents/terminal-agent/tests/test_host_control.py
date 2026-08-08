from __future__ import annotations

import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime

import pytest
from ruach_host_control_service import (
    HostControlAuthenticator,
    HostControlOperation,
    HostControlRequest,
    HostControlResponse,
    HostControlResponseAuthenticator,
    HostControlResponseError,
    HostControlResponseStatus,
    HostRuntimeState,
    RuntimeArtifact,
    RuntimeManifest,
)
from ruach_terminal_agent import (
    HostControlCoordinator,
    HostControlCoordinatorError,
    HostControlSequenceStore,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_KEY = b"c" * 32


class _SigningTransport:
    def __init__(self) -> None:
        self.requests: list[HostControlRequest] = []
        self._request_authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
        self._response_authenticator = HostControlResponseAuthenticator(_KEY)

    def exchange(self, request: HostControlRequest) -> HostControlResponse:
        self._request_authenticator.verify(request, now=request.issued_at)
        self.requests.append(request)
        return self._response_authenticator.sign(
            HostControlResponse(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.COMPLETED,
                reason_code="HOST_CONTROL_RUNTIME_BLOCKED",
                runtime_state=HostRuntimeState.BLOCKED,
                application_control_eligible=False,
                server_time=request.issued_at,
                safety_evidence=None,
                authentication_tag="0" * 64,
            )
        )


class _FailingTransport:
    def exchange(self, request: HostControlRequest) -> HostControlResponse:
        del request
        raise RuntimeError("transport unavailable")


class _MisbindingTransport(_SigningTransport):
    def exchange(self, request: HostControlRequest) -> HostControlResponse:
        response = super().exchange(request)
        changed = replace(response, sequence=response.sequence + 1, authentication_tag="0" * 64)
        return self._response_authenticator.sign(changed)


def test_coordinator_authenticates_requests_and_persists_monotonic_sequences() -> None:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    transport = _SigningTransport()
    with tempfile.TemporaryDirectory() as temporary:
        first = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=transport,
        )
        first.execute(
            _DEPLOYMENT_ID,
            HostControlOperation.QUERY_STATUS,
            manifest_digest="a" * 64,
            safety_epoch=4,
            now=now,
        )
        restarted = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=transport,
        )
        restarted.execute(
            _DEPLOYMENT_ID,
            HostControlOperation.STOP_TERMINAL,
            manifest_digest="a" * 64,
            safety_epoch=5,
            now=now,
        )

        assert [request.sequence for request in transport.requests] == [1, 2]
        assert [request.safety_epoch for request in transport.requests] == [4, 5]
        assert all(request.expires_at > request.issued_at for request in transport.requests)


def test_safety_epoch_rollback_is_rejected_before_transport_exchange() -> None:
    transport = _SigningTransport()
    with tempfile.TemporaryDirectory() as temporary:
        coordinator = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=transport,
        )
        coordinator.execute(
            _DEPLOYMENT_ID,
            HostControlOperation.QUERY_STATUS,
            manifest_digest="b" * 64,
            safety_epoch=8,
        )

        with pytest.raises(HostControlCoordinatorError, match="rollback"):
            coordinator.execute(
                _DEPLOYMENT_ID,
                HostControlOperation.START_TERMINAL,
                manifest_digest="b" * 64,
                safety_epoch=7,
            )
        assert len(transport.requests) == 1


def test_concurrent_sequence_reservations_are_unique_and_gap_free() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        store = HostControlSequenceStore(temporary)

        with ThreadPoolExecutor(max_workers=8) as executor:
            sequences = list(
                executor.map(
                    lambda _index: store.reserve(_DEPLOYMENT_ID, 2),
                    range(24),
                )
            )

        assert sorted(sequences) == list(range(1, 25))


def test_failed_exchange_consumes_its_sequence_instead_of_reusing_it() -> None:
    transport = _SigningTransport()
    with tempfile.TemporaryDirectory() as temporary:
        failing = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=_FailingTransport(),
        )
        with pytest.raises(RuntimeError, match="unavailable"):
            failing.execute(
                _DEPLOYMENT_ID,
                HostControlOperation.QUERY_STATUS,
                manifest_digest="c" * 64,
                safety_epoch=1,
            )

        recovered = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=transport,
        )
        recovered.execute(
            _DEPLOYMENT_ID,
            HostControlOperation.QUERY_STATUS,
            manifest_digest="c" * 64,
            safety_epoch=1,
        )
        assert transport.requests[0].sequence == 2


def test_response_binding_is_verified_even_for_an_injected_transport() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        coordinator = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=_MisbindingTransport(),
        )
        with pytest.raises(HostControlResponseError, match="sequence binding"):
            coordinator.execute(
                _DEPLOYMENT_ID,
                HostControlOperation.QUERY_STATUS,
                manifest_digest="d" * 64,
                safety_epoch=1,
            )


def test_manifest_publication_is_authenticated_and_digest_bound() -> None:
    manifest = RuntimeManifest(
        deployment_id=_DEPLOYMENT_ID,
        generation=2,
        terminal_sha256="1" * 64,
        bootstrap_config_sha256="2" * 64,
        disabled_config_sha256="3" * 64,
        active_config_sha256="4" * 64,
        expert=RuntimeArtifact("example.ex5", "5" * 64),
        settings=None,
        application_control_policy_sha256="6" * 64,
    )
    transport = _SigningTransport()
    with tempfile.TemporaryDirectory() as temporary:
        coordinator = HostControlCoordinator(
            _HOST_ID,
            _KEY,
            temporary,
            transport=transport,
        )

        coordinator.publish_manifest(manifest, safety_epoch=3)

        request = transport.requests[0]
        assert request.operation is HostControlOperation.PUBLISH_RUNTIME_MANIFEST
        assert request.runtime_manifest == manifest
        assert request.manifest_digest == manifest.digest
