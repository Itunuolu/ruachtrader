from __future__ import annotations

import threading
from typing import Protocol
from uuid import UUID

from .safety import SafetyRuntimeState


class ContainedRuntime(Protocol):
    @property
    def process_id(self) -> int | None: ...

    def stop(self) -> None: ...


class RuntimeSupervisorError(RuntimeError):
    """Raised when the host runtime ownership boundary is violated."""


class HostRuntimeSupervisor:
    """Owns the service-managed contained runtime registry used by the safety guard."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._runtimes: dict[str, ContainedRuntime] = {}

    @staticmethod
    def _deployment_id(value: str) -> str:
        try:
            return str(UUID(value))
        except ValueError as exc:
            raise RuntimeSupervisorError("Deployment ID is invalid") from exc

    def attach(self, deployment_id: str, runtime: ContainedRuntime) -> None:
        normalized_id = self._deployment_id(deployment_id)
        with self._lock:
            existing = self._runtimes.get(normalized_id)
            if existing is not None and existing is not runtime:
                raise RuntimeSupervisorError("A different contained runtime is already owned")
            self._runtimes[normalized_id] = runtime

    def state(self, deployment_id: str) -> SafetyRuntimeState:
        normalized_id = self._deployment_id(deployment_id)
        with self._lock:
            runtime = self._runtimes.get(normalized_id)
            if runtime is None or runtime.process_id is None:
                return SafetyRuntimeState.STOPPED
            return SafetyRuntimeState.RUNNING

    def contain(self, deployment_id: str) -> bool:
        normalized_id = self._deployment_id(deployment_id)
        with self._lock:
            runtime = self._runtimes.get(normalized_id)
            if runtime is None:
                return True
            try:
                runtime.stop()
            except Exception:
                return False
            if runtime.process_id is not None:
                return False
            self._runtimes.pop(normalized_id, None)
            return True
