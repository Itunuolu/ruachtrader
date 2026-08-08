from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

_MAX_SQLITE_INTEGER = (1 << 63) - 1
_MAX_JSON_SAFE_INTEGER = (1 << 53) - 1


def _sanitize_path(path_str: str) -> Path:
    p = Path(path_str)
    resolved = p.resolve()
    if not resolved.exists():
        resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def _write_json_atomically(path: Path, value: dict[str, Any]) -> None:
    temporary_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as temporary:
            temporary_path = temporary.name
            json.dump(value, temporary, separators=(",", ":"))
            temporary.flush()
            os.fsync(temporary.fileno())
        os.replace(temporary_path, path)
    finally:
        if temporary_path is not None and os.path.exists(temporary_path):
            os.unlink(temporary_path)


class CompletedCommandStore:
    def __init__(self, storage_path: str) -> None:
        self._file = _sanitize_path(storage_path) / "completed_commands.jsonl"

    def record(self, command_id: str) -> None:
        entry = json.dumps({"command_id": command_id}, separators=(",", ":"))
        with self._file.open("a", encoding="utf-8") as f:
            f.write(entry + "\n")

    def contains(self, command_id: str) -> bool:
        if not self._file.is_file():
            return False
        with self._file.open("r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    data: dict[str, Any] = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if data.get("command_id") == command_id:
                    return True
        return False

    def truncate(self, max_lines: int = 10_000) -> int:
        if not self._file.is_file():
            return 0
        with self._file.open("r", encoding="utf-8") as f:
            lines = f.readlines()
        if len(lines) <= max_lines:
            return 0
        kept = lines[-max_lines:]
        with self._file.open("w", encoding="utf-8") as f:
            f.writelines(kept)
        return len(lines) - max_lines


class DeploymentStateStore:
    def __init__(self, storage_path: str) -> None:
        self._dir = _sanitize_path(storage_path)
        self._file = self._dir / "deployment_state.json"

    def save(self, deployment_id: str, state: dict[str, Any]) -> None:
        path = self._dir / f"{deployment_id}.json"
        _write_json_atomically(path, state)

    def load(self, deployment_id: str) -> dict[str, Any] | None:
        path = self._dir / f"{deployment_id}.json"
        if not path.is_file():
            return None
        with path.open("r", encoding="utf-8") as f:
            parsed: dict[str, Any] = json.load(f)
            return parsed

    def remove(self, deployment_id: str) -> None:
        path = self._dir / f"{deployment_id}.json"
        if path.is_file():
            path.unlink()

    def advance_command_epochs(
        self,
        deployment_id: str,
        control_plane_epoch: int,
        safety_epoch: int,
    ) -> bool:
        state = self.load(deployment_id) or {}
        current_control = state.get("controlPlaneEpoch", 0)
        current_safety = state.get("safetyEpoch", 0)
        if (
            isinstance(current_control, bool)
            or not isinstance(current_control, int)
            or current_control < 0
            or isinstance(current_safety, bool)
            or not isinstance(current_safety, int)
            or current_safety < 0
        ):
            raise ValueError("Persisted command epoch state is invalid")
        if control_plane_epoch < current_control or safety_epoch < current_safety:
            return False
        state["controlPlaneEpoch"] = control_plane_epoch
        state["safetyEpoch"] = safety_epoch
        self.save(deployment_id, state)
        return True

    def reserve_telemetry_sequence(self, deployment_id: str) -> int:
        state = self.load(deployment_id) or {}
        current = state.get("lastTelemetrySequence", 0)
        if (
            isinstance(current, bool)
            or not isinstance(current, int)
            or current < 0
            or current >= _MAX_JSON_SAFE_INTEGER
        ):
            raise ValueError("Persisted telemetry sequence is invalid")
        sequence = current + 1
        state["lastTelemetrySequence"] = sequence
        self.save(deployment_id, state)
        return sequence

    def reserve_runtime_manifest_generation(self, deployment_id: str) -> int:
        state = self.load(deployment_id) or {}
        pending_generation = state.get("pendingRuntimeManifestGeneration")
        if pending_generation is not None:
            if (
                isinstance(pending_generation, bool)
                or not isinstance(pending_generation, int)
                or pending_generation < 1
                or pending_generation > _MAX_SQLITE_INTEGER
            ):
                raise ValueError("Persisted runtime manifest generation is invalid")
            return pending_generation

        committed_generation = state.get("runtimeManifestGeneration", 0)
        if (
            isinstance(committed_generation, bool)
            or not isinstance(committed_generation, int)
            or committed_generation < 0
            or committed_generation >= _MAX_SQLITE_INTEGER
        ):
            raise ValueError("Persisted runtime manifest generation is invalid")
        generation = committed_generation + 1
        state["pendingRuntimeManifestGeneration"] = generation
        self.save(deployment_id, state)
        return generation

    def record_runtime_manifest_candidate(
        self,
        deployment_id: str,
        generation: int,
        digest: str,
    ) -> None:
        state = self.load(deployment_id) or {}
        if state.get("pendingRuntimeManifestGeneration") != generation:
            raise ValueError("Runtime manifest generation reservation is invalid")
        existing_digest = state.get("pendingRuntimeManifestDigest")
        if existing_digest is not None and existing_digest != digest:
            raise ValueError("Runtime files changed during manifest publication retry")
        state["pendingRuntimeManifestDigest"] = digest
        self.save(deployment_id, state)

    def commit_runtime_manifest(
        self,
        deployment_id: str,
        generation: int,
        digest: str,
    ) -> None:
        state = self.load(deployment_id) or {}
        if (
            state.get("pendingRuntimeManifestGeneration") != generation
            or state.get("pendingRuntimeManifestDigest") != digest
        ):
            raise ValueError("Runtime manifest candidate is not reserved")
        state["runtimeManifestGeneration"] = generation
        state["runtimeManifestDigest"] = digest
        state.pop("pendingRuntimeManifestGeneration", None)
        state.pop("pendingRuntimeManifestDigest", None)
        self.save(deployment_id, state)

    def runtime_manifest_binding(self, deployment_id: str) -> tuple[str, int] | None:
        state = self.load(deployment_id) or {}
        digest = state.get("runtimeManifestDigest")
        generation = state.get("runtimeManifestGeneration")
        if digest is None and generation is None:
            return None
        if (
            not isinstance(digest, str)
            or len(digest) != 64
            or any(character not in "0123456789abcdef" for character in digest)
            or isinstance(generation, bool)
            or not isinstance(generation, int)
            or generation < 1
            or generation > _MAX_SQLITE_INTEGER
        ):
            raise ValueError("Persisted runtime manifest binding is invalid")
        return digest, generation

    def list_deployments(self) -> list[str]:
        return [p.stem for p in self._dir.glob("*.json")]

    def save_global(self, state: dict[str, Any]) -> None:
        _write_json_atomically(self._file, state)

    def load_global(self) -> dict[str, Any] | None:
        if not self._file.is_file():
            return None
        with self._file.open("r", encoding="utf-8") as f:
            parsed: dict[str, Any] = json.load(f)
            return parsed


class LocalLogStore:
    def __init__(self, storage_path: str) -> None:
        self._dir = _sanitize_path(storage_path)
        self._file = self._dir / "agent.log"

    def append(self, line: str) -> None:
        with self._file.open("a", encoding="utf-8") as f:
            f.write(line + "\n")

    def read_recent(self, max_lines: int = 100) -> list[str]:
        if not self._file.is_file():
            return []
        with self._file.open("r", encoding="utf-8") as f:
            lines = f.readlines()
        return [line.rstrip("\n") for line in lines[-max_lines:]]
