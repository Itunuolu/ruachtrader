from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime

from .contract import HostControlAuthenticator, HostControlRequest
from .journal import AdmissionResult, HostControlJournal


@dataclass(frozen=True, slots=True)
class AdmittedHostControlRequest:
    request: HostControlRequest
    admission: AdmissionResult


class HostControlAdmissionService:
    """Validates, authenticates, and durably fences one local IPC message."""

    def __init__(
        self,
        authenticator: HostControlAuthenticator,
        journal: HostControlJournal,
    ) -> None:
        self._authenticator = authenticator
        self._journal = journal

    def admit(
        self,
        raw: Mapping[str, object],
        *,
        now: datetime | None = None,
    ) -> AdmittedHostControlRequest:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        request = HostControlRequest.from_mapping(raw)
        self._authenticator.verify(request, now=observed_at)
        admission = self._journal.admit(request, received_at=observed_at)
        return AdmittedHostControlRequest(request=request, admission=admission)
