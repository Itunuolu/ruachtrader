from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path

from .contract import HostControlRequest
from .response import (
    HostControlResponse,
    HostControlResponseStatus,
    HostRuntimeState,
)
from .safety import SafetyEvidenceEnvelope


class HostControlJournalError(RuntimeError):
    """Raised when a request violates the durable host-control fence."""


class AdmissionStatus(StrEnum):
    NEW = "new"
    DUPLICATE = "duplicate"


@dataclass(frozen=True, slots=True)
class AdmissionResult:
    status: AdmissionStatus
    request_digest: str


class HostControlJournal:
    """Durable replay, sequence, and safety-epoch fence for local requests."""

    def __init__(self, state_root: str) -> None:
        root = Path(state_root).resolve()
        if root.exists() and (not root.is_dir() or root.is_symlink()):
            raise HostControlJournalError("Host-control state root is unsafe")
        root.mkdir(parents=True, exist_ok=True)
        self._path = root / "host-control-journal.sqlite3"
        if self._path.exists() and (not self._path.is_file() or self._path.is_symlink()):
            raise HostControlJournalError("Host-control journal path is unsafe")
        self._initialize_lock = threading.Lock()
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self._path, timeout=5.0, isolation_level=None)
        connection.execute("PRAGMA busy_timeout = 5000")
        return connection

    def _initialize(self) -> None:
        with self._initialize_lock, closing(self._connect()) as connection:
            connection.executescript(
                """
                PRAGMA journal_mode = WAL;
                PRAGMA synchronous = FULL;
                CREATE TABLE IF NOT EXISTS admitted_request (
                    request_id TEXT PRIMARY KEY,
                    deployment_id TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    request_digest TEXT NOT NULL,
                    sequence INTEGER NOT NULL,
                    safety_epoch INTEGER NOT NULL,
                    received_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS deployment_fence (
                    deployment_id TEXT PRIMARY KEY,
                    last_sequence INTEGER NOT NULL,
                    safety_epoch INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS request_result (
                    request_id TEXT PRIMARY KEY,
                    deployment_id TEXT NOT NULL,
                    sequence INTEGER NOT NULL,
                    safety_epoch INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    reason_code TEXT NOT NULL,
                    runtime_state TEXT NOT NULL,
                    application_control_eligible INTEGER NOT NULL,
                    server_time TEXT NOT NULL,
                    safety_evidence_json TEXT,
                    FOREIGN KEY(request_id) REFERENCES admitted_request(request_id)
                );
                """
            )
            columns = {
                str(row[1])
                for row in connection.execute("PRAGMA table_info(request_result)").fetchall()
            }
            if "safety_evidence_json" not in columns:
                connection.execute(
                    "ALTER TABLE request_result ADD COLUMN safety_evidence_json TEXT"
                )

    def admit(
        self,
        request: HostControlRequest,
        *,
        received_at: datetime | None = None,
    ) -> AdmissionResult:
        request_digest = hashlib.sha256(request.canonical_bytes()).hexdigest()
        timestamp = (received_at or datetime.now(UTC)).astimezone(UTC).isoformat()
        with closing(self._connect()) as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                previous = connection.execute(
                    "SELECT request_digest FROM admitted_request WHERE request_id = ?",
                    (request.request_id,),
                ).fetchone()
                if previous is not None:
                    if previous[0] != request_digest:
                        raise HostControlJournalError(
                            "Host-control request ID was reused with different content"
                        )
                    connection.execute("COMMIT")
                    return AdmissionResult(AdmissionStatus.DUPLICATE, request_digest)

                fence = connection.execute(
                    """
                    SELECT last_sequence, safety_epoch
                    FROM deployment_fence
                    WHERE deployment_id = ?
                    """,
                    (request.deployment_id,),
                ).fetchone()
                if fence is not None:
                    last_sequence, safety_epoch = int(fence[0]), int(fence[1])
                    if request.sequence <= last_sequence:
                        raise HostControlJournalError("Host-control request sequence is stale")
                    if request.safety_epoch < safety_epoch:
                        raise HostControlJournalError("Host-control safety epoch is stale")

                connection.execute(
                    """
                    INSERT INTO admitted_request (
                        request_id,
                        deployment_id,
                        operation,
                        request_digest,
                        sequence,
                        safety_epoch,
                        received_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        request.request_id,
                        request.deployment_id,
                        request.operation.value,
                        request_digest,
                        request.sequence,
                        request.safety_epoch,
                        timestamp,
                    ),
                )
                connection.execute(
                    """
                    INSERT INTO deployment_fence (deployment_id, last_sequence, safety_epoch)
                    VALUES (?, ?, ?)
                    ON CONFLICT(deployment_id) DO UPDATE SET
                        last_sequence = excluded.last_sequence,
                        safety_epoch = MAX(deployment_fence.safety_epoch, excluded.safety_epoch)
                    """,
                    (
                        request.deployment_id,
                        request.sequence,
                        request.safety_epoch,
                    ),
                )
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise
        return AdmissionResult(AdmissionStatus.NEW, request_digest)

    def record_result(self, response: HostControlResponse) -> None:
        values = (
            response.request_id,
            response.deployment_id,
            response.sequence,
            response.safety_epoch,
            response.status.value,
            response.reason_code,
            response.runtime_state.value,
            int(response.application_control_eligible),
            response.server_time.astimezone(UTC).isoformat(),
            (
                json.dumps(
                    response.safety_evidence.to_mapping(),
                    separators=(",", ":"),
                    sort_keys=True,
                )
                if response.safety_evidence is not None
                else None
            ),
        )
        with closing(self._connect()) as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                admitted = connection.execute(
                    """
                    SELECT deployment_id, sequence, safety_epoch
                    FROM admitted_request
                    WHERE request_id = ?
                    """,
                    (response.request_id,),
                ).fetchone()
                if admitted is None:
                    raise HostControlJournalError("Host-control result has no admitted request")
                if (
                    admitted[0] != response.deployment_id
                    or int(admitted[1]) != response.sequence
                    or int(admitted[2]) != response.safety_epoch
                ):
                    raise HostControlJournalError(
                        "Host-control result does not match its admitted request"
                    )
                existing = connection.execute(
                    """
                    SELECT
                        request_id,
                        deployment_id,
                        sequence,
                        safety_epoch,
                        status,
                        reason_code,
                        runtime_state,
                        application_control_eligible,
                        server_time
                        , safety_evidence_json
                    FROM request_result
                    WHERE request_id = ?
                    """,
                    (response.request_id,),
                ).fetchone()
                if existing is not None:
                    existing_values = tuple(existing)
                    if existing_values != values:
                        raise HostControlJournalError(
                            "Host-control request result changed after completion"
                        )
                    connection.execute("COMMIT")
                    return
                connection.execute(
                    """
                    INSERT INTO request_result (
                        request_id,
                        deployment_id,
                        sequence,
                        safety_epoch,
                        status,
                        reason_code,
                        runtime_state,
                        application_control_eligible,
                        server_time,
                        safety_evidence_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    values,
                )
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise

    def load_result(self, request_id: str) -> HostControlResponse | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                """
                SELECT
                    request_id,
                    deployment_id,
                    sequence,
                    safety_epoch,
                    status,
                    reason_code,
                    runtime_state,
                    application_control_eligible,
                    server_time
                    , safety_evidence_json
                FROM request_result
                WHERE request_id = ?
                """,
                (request_id,),
            ).fetchone()
        if row is None:
            return None
        return HostControlResponse(
            request_id=str(row[0]),
            deployment_id=str(row[1]),
            sequence=int(row[2]),
            safety_epoch=int(row[3]),
            status=HostControlResponseStatus(str(row[4])),
            reason_code=str(row[5]),
            runtime_state=HostRuntimeState(str(row[6])),
            application_control_eligible=bool(row[7]),
            server_time=datetime.fromisoformat(str(row[8])).astimezone(UTC),
            safety_evidence=(
                SafetyEvidenceEnvelope.from_mapping(json.loads(str(row[9])))
                if row[9] is not None
                else None
            ),
            authentication_tag="0" * 64,
        )
