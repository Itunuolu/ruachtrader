from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import sqlite3
from collections.abc import Mapping
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import cast
from uuid import UUID, uuid4

_SCHEMA_VERSION = "RT-HOST-MANIFEST-1"
_BROKER_ENVIRONMENT = "DERIV_DEMO"
_MAX_MANIFEST_BYTES = 16 * 1024
_MAX_SQLITE_INTEGER = (1 << 63) - 1
_FILE_ATTRIBUTE_REPARSE_POINT = 0x00000400
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_SAFE_FILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")
_MANIFEST_KEYS = frozenset(
    {
        "schemaVersion",
        "deploymentId",
        "generation",
        "brokerEnvironment",
        "terminalSha256",
        "bootstrapConfigSha256",
        "disabledConfigSha256",
        "activeConfigSha256",
        "expert",
        "settings",
        "applicationControlPolicySha256",
        "dllImportsAllowed",
        "sourceCompilationAllowed",
    }
)
_ARTIFACT_KEYS = frozenset({"fileName", "sha256"})
_WINDOWS_RESERVED_STEMS = frozenset(
    {
        "aux",
        "clock$",
        "con",
        "nul",
        "prn",
        *(f"com{index}" for index in range(1, 10)),
        *(f"lpt{index}" for index in range(1, 10)),
    }
)


class RuntimeManifestError(RuntimeError):
    """Raised when a privileged runtime manifest cannot be trusted."""


def _required_uuid(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise RuntimeManifestError(f"{field} is invalid")
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise RuntimeManifestError(f"{field} is invalid") from exc


def _required_sha256(value: object, field: str) -> str:
    if not isinstance(value, str) or not _SHA256.fullmatch(value):
        raise RuntimeManifestError(f"{field} is invalid")
    return value


def _required_generation(value: object) -> int:
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value < 1
        or value > _MAX_SQLITE_INTEGER
    ):
        raise RuntimeManifestError("generation is invalid")
    return value


def _is_reparse_point(path: Path) -> bool:
    attributes = getattr(path.stat(follow_symlinks=False), "st_file_attributes", 0)
    return bool(attributes & _FILE_ATTRIBUTE_REPARSE_POINT)


def _reject_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    parsed: dict[str, object] = {}
    for key, value in pairs:
        if key in parsed:
            raise RuntimeManifestError("Runtime manifest contains duplicate fields")
        parsed[key] = value
    return parsed


@dataclass(frozen=True, slots=True)
class RuntimeArtifact:
    file_name: str
    sha256: str

    @classmethod
    def from_mapping(
        cls,
        raw: Mapping[str, object],
        *,
        required_suffix: str,
        field: str,
    ) -> RuntimeArtifact:
        if frozenset(raw) != _ARTIFACT_KEYS:
            raise RuntimeManifestError(f"{field} fields are invalid")
        file_name = raw.get("fileName")
        if (
            not isinstance(file_name, str)
            or not _SAFE_FILE_NAME.fullmatch(file_name)
            or Path(file_name).name != file_name
            or Path(file_name).suffix.casefold() != required_suffix
            or Path(file_name).stem.casefold() in _WINDOWS_RESERVED_STEMS
        ):
            raise RuntimeManifestError(f"{field}.fileName is invalid")
        return cls(
            file_name=file_name,
            sha256=_required_sha256(raw.get("sha256"), f"{field}.sha256"),
        )

    def to_mapping(self) -> dict[str, object]:
        return {"fileName": self.file_name, "sha256": self.sha256}


@dataclass(frozen=True, slots=True)
class RuntimeManifest:
    deployment_id: str
    generation: int
    terminal_sha256: str
    bootstrap_config_sha256: str
    disabled_config_sha256: str
    active_config_sha256: str
    expert: RuntimeArtifact
    settings: RuntimeArtifact | None
    application_control_policy_sha256: str

    @classmethod
    def from_mapping(cls, raw: Mapping[str, object]) -> RuntimeManifest:
        if frozenset(raw) != _MANIFEST_KEYS:
            raise RuntimeManifestError("Runtime manifest fields are invalid")
        if raw.get("schemaVersion") != _SCHEMA_VERSION:
            raise RuntimeManifestError("Runtime manifest schema is unsupported")
        if raw.get("brokerEnvironment") != _BROKER_ENVIRONMENT:
            raise RuntimeManifestError("Runtime manifest broker environment is unsupported")
        if raw.get("dllImportsAllowed") is not False:
            raise RuntimeManifestError("Runtime manifest cannot allow DLL imports")
        if raw.get("sourceCompilationAllowed") is not False:
            raise RuntimeManifestError("Runtime manifest cannot allow source compilation")

        expert_raw = raw.get("expert")
        if not isinstance(expert_raw, dict):
            raise RuntimeManifestError("expert is invalid")
        settings_raw = raw.get("settings")
        if settings_raw is not None and not isinstance(settings_raw, dict):
            raise RuntimeManifestError("settings is invalid")

        return cls(
            deployment_id=_required_uuid(raw.get("deploymentId"), "deploymentId"),
            generation=_required_generation(raw.get("generation")),
            terminal_sha256=_required_sha256(raw.get("terminalSha256"), "terminalSha256"),
            bootstrap_config_sha256=_required_sha256(
                raw.get("bootstrapConfigSha256"),
                "bootstrapConfigSha256",
            ),
            disabled_config_sha256=_required_sha256(
                raw.get("disabledConfigSha256"),
                "disabledConfigSha256",
            ),
            active_config_sha256=_required_sha256(
                raw.get("activeConfigSha256"),
                "activeConfigSha256",
            ),
            expert=RuntimeArtifact.from_mapping(
                cast(dict[str, object], expert_raw),
                required_suffix=".ex5",
                field="expert",
            ),
            settings=(
                RuntimeArtifact.from_mapping(
                    cast(dict[str, object], settings_raw),
                    required_suffix=".set",
                    field="settings",
                )
                if settings_raw is not None
                else None
            ),
            application_control_policy_sha256=_required_sha256(
                raw.get("applicationControlPolicySha256"),
                "applicationControlPolicySha256",
            ),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "activeConfigSha256": self.active_config_sha256,
            "applicationControlPolicySha256": self.application_control_policy_sha256,
            "bootstrapConfigSha256": self.bootstrap_config_sha256,
            "brokerEnvironment": _BROKER_ENVIRONMENT,
            "deploymentId": self.deployment_id,
            "disabledConfigSha256": self.disabled_config_sha256,
            "dllImportsAllowed": False,
            "expert": self.expert.to_mapping(),
            "generation": self.generation,
            "schemaVersion": _SCHEMA_VERSION,
            "settings": self.settings.to_mapping() if self.settings is not None else None,
            "sourceCompilationAllowed": False,
            "terminalSha256": self.terminal_sha256,
        }

    def canonical_bytes(self) -> bytes:
        return json.dumps(
            self.to_mapping(),
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("ascii")

    @property
    def digest(self) -> str:
        return hashlib.sha256(self.canonical_bytes()).hexdigest()


class RuntimeManifestStore:
    """Publishes immutable manifests under a service-owned state root."""

    def __init__(
        self,
        state_root: str,
        instance_root: str,
        *,
        expected_application_control_policy_sha256: str | None = None,
    ) -> None:
        configured_root = Path(state_root)
        if not configured_root.is_absolute():
            raise RuntimeManifestError("Runtime manifest state root must be absolute")
        if configured_root.exists() and (
            not configured_root.is_dir()
            or configured_root.is_symlink()
            or _is_reparse_point(configured_root)
        ):
            raise RuntimeManifestError("Runtime manifest state root is unsafe")
        configured_root.mkdir(parents=True, exist_ok=True)
        self._state_root = configured_root.resolve()
        self._manifest_root = self._state_root / "runtime-manifests"
        self._ensure_directory(self._manifest_root, parent=self._state_root)
        self._index_path = self._state_root / "runtime-manifests.sqlite3"
        if self._index_path.exists() and (
            not self._index_path.is_file()
            or self._index_path.is_symlink()
            or _is_reparse_point(self._index_path)
        ):
            raise RuntimeManifestError("Runtime manifest index is unsafe")
        self._initialize_index()
        configured_instance_root = Path(instance_root)
        if not configured_instance_root.is_absolute():
            raise RuntimeManifestError("Runtime instance root must be absolute")
        self._instance_root = configured_instance_root.resolve()
        self._expected_policy_digest = (
            _required_sha256(
                expected_application_control_policy_sha256,
                "expectedApplicationControlPolicySha256",
            )
            if expected_application_control_policy_sha256 is not None
            else None
        )

    def publish(self, manifest: RuntimeManifest) -> str:
        manifest = RuntimeManifest.from_mapping(manifest.to_mapping())
        self._validate_policy_binding(manifest)
        self._validate_runtime_files(manifest)
        digest = manifest.digest
        deployment_root = self._deployment_root(manifest.deployment_id)
        self._ensure_directory(deployment_root, parent=self._manifest_root)
        path = deployment_root / f"{digest}.json"
        temporary_path = deployment_root / f".{digest}.{uuid4()}.tmp"
        content = manifest.canonical_bytes()
        descriptor = os.open(
            temporary_path,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL,
            0o600,
        )
        try:
            with os.fdopen(descriptor, "wb") as destination:
                destination.write(content)
                destination.flush()
                os.fsync(destination.fileno())
            try:
                os.link(temporary_path, path)
            except FileExistsError as error:
                existing_content = b""
                if path.is_file() and not path.is_symlink() and not _is_reparse_point(path):
                    with path.open("rb") as existing_source:
                        existing_content = existing_source.read(_MAX_MANIFEST_BYTES + 1)
                if len(existing_content) > _MAX_MANIFEST_BYTES or not hmac.compare_digest(
                    existing_content, content
                ):
                    raise RuntimeManifestError("Runtime manifest digest collision") from error
        finally:
            temporary_path.unlink(missing_ok=True)
        self._advance_generation(manifest, digest)
        return digest

    def resolve(self, deployment_id: str, expected_digest: str) -> RuntimeManifest:
        normalized_id = _required_uuid(deployment_id, "deploymentId")
        digest = _required_sha256(expected_digest, "manifestDigest")
        deployment_root = self._deployment_root(normalized_id)
        if (
            not deployment_root.is_dir()
            or deployment_root.is_symlink()
            or _is_reparse_point(deployment_root)
        ):
            raise RuntimeManifestError("Runtime manifest is unavailable")
        path = deployment_root / f"{digest}.json"
        if not path.is_file() or path.is_symlink() or _is_reparse_point(path):
            raise RuntimeManifestError("Runtime manifest is unavailable")
        if deployment_root.resolve() not in path.resolve().parents:
            raise RuntimeManifestError("Runtime manifest path is unsafe")

        with path.open("rb") as source:
            content = source.read(_MAX_MANIFEST_BYTES + 1)
        if not content or len(content) > _MAX_MANIFEST_BYTES:
            raise RuntimeManifestError("Runtime manifest size is invalid")
        if not hmac.compare_digest(hashlib.sha256(content).hexdigest(), digest):
            raise RuntimeManifestError("Runtime manifest digest does not match")
        try:
            decoded = content.decode("ascii")
            parsed = json.loads(decoded, object_pairs_hook=_reject_duplicate_keys)
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RuntimeManifestError("Runtime manifest encoding is invalid") from exc
        if not isinstance(parsed, dict):
            raise RuntimeManifestError("Runtime manifest must be a JSON object")
        manifest = RuntimeManifest.from_mapping(cast(dict[str, object], parsed))
        if manifest.canonical_bytes() != content:
            raise RuntimeManifestError("Runtime manifest is not canonical")
        if manifest.deployment_id != normalized_id:
            raise RuntimeManifestError("Runtime manifest deployment binding is invalid")
        self._require_current_binding(manifest, digest)
        self._validate_policy_binding(manifest)
        self._validate_runtime_files(manifest)
        return manifest

    def _deployment_root(self, deployment_id: str) -> Path:
        normalized_id = _required_uuid(deployment_id, "deploymentId")
        candidate = self._manifest_root / normalized_id
        if self._manifest_root.resolve() not in candidate.resolve().parents:
            raise RuntimeManifestError("Runtime manifest path escapes the state root")
        return candidate

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self._index_path, timeout=30.0)
        connection.execute("PRAGMA busy_timeout = 30000")
        connection.execute("PRAGMA synchronous = FULL")
        return connection

    def _initialize_index(self) -> None:
        with closing(self._connect()) as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS current_runtime_manifest (
                    deployment_id TEXT PRIMARY KEY,
                    generation INTEGER NOT NULL CHECK (generation > 0),
                    digest TEXT NOT NULL
                        CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*')
                )
                """
            )
            connection.commit()

    def _advance_generation(self, manifest: RuntimeManifest, digest: str) -> None:
        with closing(self._connect()) as connection:
            try:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute(
                    """
                    SELECT generation, digest
                    FROM current_runtime_manifest
                    WHERE deployment_id = ?
                    """,
                    (manifest.deployment_id,),
                ).fetchone()
                if row is not None:
                    current_generation, current_digest = int(row[0]), str(row[1])
                    if manifest.generation < current_generation:
                        raise RuntimeManifestError("Runtime manifest generation rollback rejected")
                    if manifest.generation == current_generation and not hmac.compare_digest(
                        digest,
                        current_digest,
                    ):
                        raise RuntimeManifestError("Runtime manifest generation reuse rejected")
                connection.execute(
                    """
                    INSERT INTO current_runtime_manifest (deployment_id, generation, digest)
                    VALUES (?, ?, ?)
                    ON CONFLICT(deployment_id) DO UPDATE SET
                        generation = excluded.generation,
                        digest = excluded.digest
                    """,
                    (manifest.deployment_id, manifest.generation, digest),
                )
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise

    def _require_current_binding(self, manifest: RuntimeManifest, digest: str) -> None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                """
                SELECT generation, digest
                FROM current_runtime_manifest
                WHERE deployment_id = ?
                """,
                (manifest.deployment_id,),
            ).fetchone()
        if (
            row is None
            or int(row[0]) != manifest.generation
            or not hmac.compare_digest(str(row[1]), digest)
        ):
            raise RuntimeManifestError("Runtime manifest is not the current generation")

    def _validate_policy_binding(self, manifest: RuntimeManifest) -> None:
        if self._expected_policy_digest is not None and not hmac.compare_digest(
            self._expected_policy_digest,
            manifest.application_control_policy_sha256,
        ):
            raise RuntimeManifestError("Runtime manifest application-control binding is invalid")

    def _validate_runtime_files(self, manifest: RuntimeManifest) -> None:
        deployment_root = self._instance_root / manifest.deployment_id
        terminal_root = deployment_root / "terminal_data"
        config_root = terminal_root / "Config"
        expert_root = terminal_root / "MQL5" / "Experts"
        settings_root = terminal_root / "MQL5" / "Presets"
        paths = {
            terminal_root / "terminal64.exe": manifest.terminal_sha256,
            config_root / "bootstrap.ini": manifest.bootstrap_config_sha256,
            config_root / "startup.ini": manifest.disabled_config_sha256,
            config_root / "startup-active.ini": manifest.active_config_sha256,
            expert_root / manifest.expert.file_name: manifest.expert.sha256,
        }
        if manifest.settings is not None:
            paths[settings_root / manifest.settings.file_name] = manifest.settings.sha256

        directories = {
            self._instance_root,
            deployment_root,
            terminal_root,
            config_root,
            expert_root,
        }
        if manifest.settings is not None:
            directories.add(settings_root)
        if any(
            not path.is_dir() or path.is_symlink() or _is_reparse_point(path)
            for path in directories
        ):
            raise RuntimeManifestError("Runtime manifest references an unsafe directory")
        if self._instance_root not in deployment_root.resolve().parents:
            raise RuntimeManifestError("Runtime manifest deployment path is unsafe")

        for path, expected_digest in paths.items():
            if (
                not path.is_file()
                or path.is_symlink()
                or _is_reparse_point(path)
                or deployment_root.resolve() not in path.resolve().parents
            ):
                raise RuntimeManifestError("Runtime manifest references an unsafe file")
            if not hmac.compare_digest(self._sha256_of(path), expected_digest):
                raise RuntimeManifestError("Runtime file hash does not match the manifest")

    @staticmethod
    def _sha256_of(path: Path) -> str:
        hasher = hashlib.sha256()
        with path.open("rb") as source:
            while chunk := source.read(65_536):
                hasher.update(chunk)
        return hasher.hexdigest()

    @staticmethod
    def _ensure_directory(path: Path, *, parent: Path) -> None:
        path.mkdir(parents=False, exist_ok=True)
        if not path.is_dir() or path.is_symlink() or _is_reparse_point(path):
            raise RuntimeManifestError("Runtime manifest directory is unsafe")
        if parent.resolve() not in path.resolve().parents:
            raise RuntimeManifestError("Runtime manifest directory escapes the state root")
