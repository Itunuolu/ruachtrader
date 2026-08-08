from __future__ import annotations

import hashlib
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import pytest
from ruach_host_control_service import (
    RuntimeArtifact,
    RuntimeManifest,
    RuntimeManifestError,
    RuntimeManifestStore,
)

_DEPLOYMENT_ID = "ea43d3c5-b49c-4a18-bc3e-d94a1445112a"
_POLICY_DIGEST = "f" * 64


def _sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _write_runtime(instance_root: Path) -> RuntimeManifest:
    terminal_root = instance_root / _DEPLOYMENT_ID / "terminal_data"
    config_root = terminal_root / "Config"
    experts_root = terminal_root / "MQL5" / "Experts"
    presets_root = terminal_root / "MQL5" / "Presets"
    config_root.mkdir(parents=True)
    experts_root.mkdir(parents=True)
    presets_root.mkdir(parents=True)
    content = {
        terminal_root / "terminal64.exe": b"trusted-terminal",
        config_root / "bootstrap.ini": b"bootstrap",
        config_root / "startup.ini": b"disabled",
        config_root / "startup-active.ini": b"active",
        experts_root / "example.ex5": b"compiled-ea",
        presets_root / "example.set": b"Lots=0.01",
    }
    for path, value in content.items():
        path.write_bytes(value)
    return RuntimeManifest(
        deployment_id=_DEPLOYMENT_ID,
        generation=1,
        terminal_sha256=_sha256(content[terminal_root / "terminal64.exe"]),
        bootstrap_config_sha256=_sha256(content[config_root / "bootstrap.ini"]),
        disabled_config_sha256=_sha256(content[config_root / "startup.ini"]),
        active_config_sha256=_sha256(content[config_root / "startup-active.ini"]),
        expert=RuntimeArtifact("example.ex5", _sha256(content[experts_root / "example.ex5"])),
        settings=RuntimeArtifact("example.set", _sha256(content[presets_root / "example.set"])),
        application_control_policy_sha256=_POLICY_DIGEST,
    )


def test_service_owned_manifest_is_canonical_immutable_and_digest_bound() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        state_root = root / "service-state"
        instance_root = root / "instances"
        manifest = _write_runtime(instance_root)
        store = RuntimeManifestStore(
            str(state_root),
            str(instance_root),
            expected_application_control_policy_sha256=_POLICY_DIGEST,
        )

        digest = store.publish(manifest)
        repeated_digest = store.publish(manifest)
        resolved = store.resolve(_DEPLOYMENT_ID, digest)

        assert digest == manifest.digest == repeated_digest
        assert resolved == manifest
        stored = state_root / "runtime-manifests" / _DEPLOYMENT_ID / f"{digest}.json"
        assert stored.read_bytes() == manifest.canonical_bytes()


def test_concurrent_idempotent_publishers_expose_only_a_complete_manifest() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        state_root = root / "service-state"
        instance_root = root / "instances"
        manifest = _write_runtime(instance_root)
        store = RuntimeManifestStore(str(state_root), str(instance_root))

        with ThreadPoolExecutor(max_workers=8) as executor:
            digests = list(executor.map(lambda _index: store.publish(manifest), range(16)))

        assert digests == [manifest.digest] * 16
        assert store.resolve(_DEPLOYMENT_ID, manifest.digest) == manifest


def test_runtime_tampering_invalidates_an_existing_manifest() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        state_root = root / "service-state"
        instance_root = root / "instances"
        manifest = _write_runtime(instance_root)
        store = RuntimeManifestStore(str(state_root), str(instance_root))
        digest = store.publish(manifest)
        expert = (
            instance_root / _DEPLOYMENT_ID / "terminal_data" / "MQL5" / "Experts" / "example.ex5"
        )
        expert.write_bytes(b"changed")

        with pytest.raises(RuntimeManifestError, match="hash"):
            store.resolve(_DEPLOYMENT_ID, digest)


def test_manifest_rejects_noncanonical_or_mismatched_policy_content() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        state_root = root / "service-state"
        instance_root = root / "instances"
        manifest = _write_runtime(instance_root)
        store = RuntimeManifestStore(
            str(state_root),
            str(instance_root),
            expected_application_control_policy_sha256="a" * 64,
        )

        with pytest.raises(RuntimeManifestError, match="application-control"):
            store.publish(manifest)

        raw = manifest.to_mapping()
        raw["sourceCompilationAllowed"] = True
        with pytest.raises(RuntimeManifestError, match="source compilation"):
            RuntimeManifest.from_mapping(raw)

        duplicate = (
            manifest.canonical_bytes()
            .decode("ascii")
            .replace(
                '"generation":1',
                '"generation":1,"generation":1',
            )
            .encode("ascii")
        )
        duplicate_store = RuntimeManifestStore(
            str(root / "duplicate-state"),
            str(instance_root),
        )
        duplicate_digest = _sha256(duplicate)
        duplicate_root = root / "duplicate-state" / "runtime-manifests" / _DEPLOYMENT_ID
        duplicate_root.mkdir()
        (duplicate_root / f"{duplicate_digest}.json").write_bytes(duplicate)
        with pytest.raises(RuntimeManifestError, match="duplicate"):
            duplicate_store.resolve(_DEPLOYMENT_ID, duplicate_digest)


def test_manifest_filename_and_requested_digest_cannot_select_arbitrary_paths() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        instance_root = root / "instances"
        manifest = _write_runtime(instance_root)
        raw = manifest.to_mapping()
        raw["expert"] = {"fileName": "..\\escape.ex5", "sha256": "a" * 64}
        with pytest.raises(RuntimeManifestError, match="fileName"):
            RuntimeManifest.from_mapping(raw)

        store = RuntimeManifestStore(str(root / "state"), str(instance_root))
        digest = store.publish(manifest)
        with pytest.raises(RuntimeManifestError, match="manifestDigest"):
            store.resolve(_DEPLOYMENT_ID, f"..\\{digest}")


def test_manifest_generation_rollback_and_reuse_are_rejected_durably() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        instance_root = root / "instances"
        first = _write_runtime(instance_root)
        store = RuntimeManifestStore(str(root / "state"), str(instance_root))
        store.publish(first)

        second = replace(first, generation=2)
        store.publish(second)
        assert store.resolve(_DEPLOYMENT_ID, second.digest) == second

        expert_path = (
            instance_root / _DEPLOYMENT_ID / "terminal_data" / "MQL5" / "Experts" / "example.ex5"
        )
        expert_path.write_bytes(b"replacement-ea")
        reused = replace(
            second,
            expert=RuntimeArtifact("example.ex5", _sha256(b"replacement-ea")),
        )
        with pytest.raises(RuntimeManifestError, match="reuse"):
            store.publish(reused)
        with pytest.raises(RuntimeManifestError, match="current generation"):
            store.resolve(_DEPLOYMENT_ID, reused.digest)

        rolled_back = replace(reused, generation=1)
        with pytest.raises(RuntimeManifestError, match="rollback"):
            store.publish(rolled_back)
