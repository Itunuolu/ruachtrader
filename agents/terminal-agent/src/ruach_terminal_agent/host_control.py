from __future__ import annotations

import secrets
import sqlite3
import threading
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Protocol
from uuid import UUID, uuid4

from ruach_host_control_service import (
    HostControlAuthenticator,
    HostControlOperation,
    HostControlRequest,
    HostControlResponse,
    HostControlResponseAuthenticator,
    RuntimeManifest,
    SafetyLeaseEnvelope,
    SafetyReconciliationEnvelope,
    WindowsHostControlClient,
)

_MAX_SQLITE_INTEGER = (1 << 63) - 1
_REQUEST_LIFETIME = timedelta(seconds=20)


class HostControlCoordinatorError(RuntimeError):
    """Raised when a local host-control request cannot be safely sequenced."""


class HostControlTransport(Protocol):
    def exchange(self, request: HostControlRequest) -> HostControlResponse: ...


class HostControlSequenceStore:
    """Durably reserves monotonic per-deployment request sequences."""

    def __init__(self, state_root: str) -> None:
        root = Path(state_root).resolve()
        if root.exists() and (not root.is_dir() or root.is_symlink()):
            raise HostControlCoordinatorError("Host-control client state root is unsafe")
        root.mkdir(parents=True, exist_ok=True)
        self._path = root / "host-control-client.sqlite3"
        if self._path.exists() and (not self._path.is_file() or self._path.is_symlink()):
            raise HostControlCoordinatorError("Host-control client state path is unsafe")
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
                CREATE TABLE IF NOT EXISTS deployment_sequence (
                    deployment_id TEXT PRIMARY KEY,
                    last_sequence INTEGER NOT NULL,
                    safety_epoch INTEGER NOT NULL
                );
                """
            )

    def reserve(self, deployment_id: str, safety_epoch: int) -> int:
        try:
            normalized_id = str(UUID(deployment_id))
        except (AttributeError, ValueError) as exc:
            raise HostControlCoordinatorError("Deployment ID is invalid") from exc
        if (
            isinstance(safety_epoch, bool)
            or not isinstance(safety_epoch, int)
            or safety_epoch < 0
            or safety_epoch > _MAX_SQLITE_INTEGER
        ):
            raise HostControlCoordinatorError("Safety epoch is invalid")

        with closing(self._connect()) as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute(
                    """
                    SELECT last_sequence, safety_epoch
                    FROM deployment_sequence
                    WHERE deployment_id = ?
                    """,
                    (normalized_id,),
                ).fetchone()
                if row is None:
                    sequence = 1
                else:
                    previous_sequence, previous_epoch = int(row[0]), int(row[1])
                    if safety_epoch < previous_epoch:
                        raise HostControlCoordinatorError("Safety epoch rollback was rejected")
                    if previous_sequence >= _MAX_SQLITE_INTEGER:
                        raise HostControlCoordinatorError("Host-control sequence is exhausted")
                    sequence = previous_sequence + 1
                connection.execute(
                    """
                    INSERT INTO deployment_sequence (
                        deployment_id,
                        last_sequence,
                        safety_epoch
                    ) VALUES (?, ?, ?)
                    ON CONFLICT(deployment_id) DO UPDATE SET
                        last_sequence = excluded.last_sequence,
                        safety_epoch = MAX(
                            deployment_sequence.safety_epoch,
                            excluded.safety_epoch
                        )
                    """,
                    (normalized_id, sequence, safety_epoch),
                )
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise
        return sequence


class HostControlCoordinator:
    """Builds fixed-schema, expiring, authenticated requests for the privileged service."""

    def __init__(
        self,
        host_id: str,
        authentication_key: bytes,
        state_root: str,
        *,
        transport: HostControlTransport | None = None,
    ) -> None:
        self._request_authenticator = HostControlAuthenticator(authentication_key, host_id)
        self._response_authenticator = HostControlResponseAuthenticator(authentication_key)
        self._sequence = HostControlSequenceStore(state_root)
        self._host_id = str(UUID(host_id))
        self._transport = transport or WindowsHostControlClient(self._response_authenticator)

    def execute(
        self,
        deployment_id: str,
        operation: HostControlOperation,
        *,
        manifest_digest: str,
        safety_epoch: int,
        runtime_manifest: RuntimeManifest | None = None,
        safety_lease: SafetyLeaseEnvelope | None = None,
        safety_reconciliation_authorization: SafetyReconciliationEnvelope | None = None,
        now: datetime | None = None,
    ) -> HostControlResponse:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        sequence = self._sequence.reserve(deployment_id, safety_epoch)
        request = HostControlRequest.from_mapping(
            {
                "schemaVersion": "RT-HOST-4",
                "requestId": str(uuid4()),
                "targetHostId": self._host_id,
                "deploymentId": deployment_id,
                "operation": operation.value,
                "manifestDigest": manifest_digest,
                "runtimeManifest": (
                    runtime_manifest.to_mapping() if runtime_manifest is not None else None
                ),
                "safetyLease": (safety_lease.to_mapping() if safety_lease is not None else None),
                "safetyReconciliationAuthorization": (
                    safety_reconciliation_authorization.to_mapping()
                    if safety_reconciliation_authorization is not None
                    else None
                ),
                "sequence": sequence,
                "safetyEpoch": safety_epoch,
                "issuedAt": observed_at.isoformat().replace("+00:00", "Z"),
                "expiresAt": (observed_at + _REQUEST_LIFETIME).isoformat().replace("+00:00", "Z"),
                "nonce": secrets.token_urlsafe(24),
                "authenticationTag": "0" * 64,
            }
        )
        signed_request = self._request_authenticator.sign(request)
        response = self._transport.exchange(signed_request)
        self._response_authenticator.verify(
            response,
            expected_request_id=signed_request.request_id,
            expected_deployment_id=signed_request.deployment_id,
            expected_sequence=signed_request.sequence,
            expected_safety_epoch=signed_request.safety_epoch,
        )
        return response

    def refresh_safety_lease(
        self,
        lease: SafetyLeaseEnvelope,
        *,
        now: datetime | None = None,
    ) -> HostControlResponse:
        return self.execute(
            lease.payload.deployment_id,
            HostControlOperation.REFRESH_SAFETY_LEASE,
            manifest_digest=lease.payload.runtime_manifest_digest,
            safety_epoch=lease.payload.safety_epoch,
            safety_lease=lease,
            now=now,
        )

    def reconcile_safety_latch(
        self,
        authorization: SafetyReconciliationEnvelope,
        *,
        now: datetime | None = None,
    ) -> HostControlResponse:
        return self.execute(
            authorization.payload.deployment_id,
            HostControlOperation.RECONCILE_SAFETY_LATCH,
            manifest_digest=authorization.payload.runtime_manifest_digest,
            safety_epoch=authorization.payload.safety_epoch,
            safety_reconciliation_authorization=authorization,
            now=now,
        )

    def publish_manifest(
        self,
        manifest: RuntimeManifest,
        *,
        safety_epoch: int,
        now: datetime | None = None,
    ) -> HostControlResponse:
        return self.execute(
            manifest.deployment_id,
            HostControlOperation.PUBLISH_RUNTIME_MANIFEST,
            manifest_digest=manifest.digest,
            safety_epoch=safety_epoch,
            runtime_manifest=manifest,
            now=now,
        )
