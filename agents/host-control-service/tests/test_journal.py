from __future__ import annotations

import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from ruach_host_control_service import (
    AdmissionStatus,
    HostControlAuthenticator,
    HostControlJournal,
    HostControlJournalError,
    HostControlRequest,
)

_HOST_ID = "cd6546a2-26e6-4d94-91bd-1f0d3c9246be"
_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_KEY = b"j" * 32


def _request(
    *,
    request_id: str | None = None,
    sequence: int = 1,
    safety_epoch: int = 2,
) -> HostControlRequest:
    now = datetime(2026, 7, 29, 12, 0, tzinfo=UTC)
    raw: dict[str, object] = {
        "schemaVersion": "RT-HOST-4",
        "requestId": request_id or str(uuid4()),
        "targetHostId": _HOST_ID,
        "deploymentId": _DEPLOYMENT_ID,
        "operation": "START_TERMINAL",
        "manifestDigest": "b" * 64,
        "runtimeManifest": None,
        "safetyLease": None,
        "safetyReconciliationAuthorization": None,
        "sequence": sequence,
        "safetyEpoch": safety_epoch,
        "issuedAt": now.isoformat().replace("+00:00", "Z"),
        "expiresAt": (now + timedelta(seconds=20)).isoformat().replace("+00:00", "Z"),
        "nonce": "durable_nonce_value_123456",
        "authenticationTag": "0" * 64,
    }
    authenticator = HostControlAuthenticator(_KEY, _HOST_ID)
    return authenticator.sign(HostControlRequest.from_mapping(raw))


def test_exact_duplicate_is_idempotent_across_journal_instances() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        request = _request()
        first = HostControlJournal(temporary).admit(request)
        second = HostControlJournal(temporary).admit(request)

        assert first.status is AdmissionStatus.NEW
        assert second.status is AdmissionStatus.DUPLICATE
        assert first.request_digest == second.request_digest


def test_changed_duplicate_request_id_is_rejected() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        journal = HostControlJournal(temporary)
        request = _request()
        journal.admit(request)
        changed = replace(request, manifest_digest="c" * 64)

        with pytest.raises(HostControlJournalError, match="different content"):
            journal.admit(changed)


def test_stale_sequence_and_safety_epoch_are_rejected() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        journal = HostControlJournal(temporary)
        journal.admit(_request(sequence=5, safety_epoch=9))

        with pytest.raises(HostControlJournalError, match="sequence"):
            journal.admit(_request(sequence=4, safety_epoch=9))
        with pytest.raises(HostControlJournalError, match="safety epoch"):
            journal.admit(_request(sequence=6, safety_epoch=8))


def test_higher_sequence_and_epoch_advance_the_fence() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        journal = HostControlJournal(temporary)
        journal.admit(_request(sequence=1, safety_epoch=2))

        result = journal.admit(_request(sequence=2, safety_epoch=3))

        assert result.status is AdmissionStatus.NEW


def test_concurrent_duplicate_delivery_has_one_new_admission() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        journal = HostControlJournal(temporary)
        request = _request()

        with ThreadPoolExecutor(max_workers=8) as executor:
            results = list(executor.map(lambda _: journal.admit(request), range(8)))

        statuses = [result.status for result in results]
        assert statuses.count(AdmissionStatus.NEW) == 1
        assert statuses.count(AdmissionStatus.DUPLICATE) == 7
