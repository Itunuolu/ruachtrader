import hashlib
import hmac
import tempfile

import pytest
from ruach_terminal_agent.command_poller import (
    CommandExpiredError,
    CommandSignatureError,
    CommandVerifier,
    canonicalize_command_json,
    command_payload_digest,
)
from ruach_terminal_agent.state_manager import CompletedCommandStore

_KEY = "synthetic-command-signing-key-32-bytes-minimum"
_COMMAND_ID = "11111111-1111-4111-8111-111111111111"
_DEPLOYMENT_ID = "22222222-2222-4222-8222-222222222222"
_TERMINAL_ID = "33333333-3333-4333-8333-333333333333"
_NONCE = "44444444-4444-4444-8444-444444444444"
_MANIFEST_DIGEST = "b" * 64
_NOW_MS = 1_700_000_000_000
_SIGNED_FIELDS = (
    "command_id",
    "command_type",
    "control_plane_epoch",
    "deployment_id",
    "expires_at_ms",
    "idempotency_key",
    "issued_at_ms",
    "manifest_digest",
    "nonce",
    "payload_digest",
    "safety_epoch",
    "schema_version",
    "signature_algorithm",
    "signing_key_id",
    "terminal_id",
)


def _sign(raw: dict[str, object], key: str = _KEY) -> dict[str, object]:
    signed = dict(raw)
    payload = signed["payload"]
    assert isinstance(payload, dict)
    signed["payload_digest"] = command_payload_digest(payload)
    signed["manifest_digest"] = payload.get("runtimeManifestDigest")
    canonical = canonicalize_command_json(
        {field: signed[field] for field in _SIGNED_FIELDS}
    ).encode("utf-8")
    signed["signature"] = hmac.new(
        key.encode("utf-8"),
        b"RT-CMD-1\x00" + canonical,
        hashlib.sha256,
    ).hexdigest()
    return signed


def _make_command(overrides: dict[str, object] | None = None) -> dict[str, object]:
    command: dict[str, object] = {
        "schema_version": "RT-CMD-1",
        "command_id": _COMMAND_ID,
        "command_type": "START_EA",
        "deployment_id": _DEPLOYMENT_ID,
        "terminal_id": _TERMINAL_ID,
        "issued_at_ms": _NOW_MS,
        "expires_at_ms": _NOW_MS + 60_000,
        "payload": {
            "runtimeManifestDigest": _MANIFEST_DIGEST,
            "symbol": "EURUSD",
        },
        "payload_digest": "0" * 64,
        "manifest_digest": _MANIFEST_DIGEST,
        "control_plane_epoch": 7,
        "safety_epoch": 9,
        "nonce": _NONCE,
        "idempotency_key": "start-1",
        "signature_algorithm": "HMAC-SHA256-RT-CMD-1",
        "signing_key_id": "local-hmac-v1",
        "signature": "0" * 64,
    }
    if overrides:
        command.update(overrides)
    return _sign(command)


class TestCommandVerifier:
    def setup_method(self) -> None:
        self._verifier = CommandVerifier(_KEY)

    def test_valid_command_matches_typescript_golden_vector(self) -> None:
        raw = _make_command()

        assert raw["payload_digest"] == (
            "9f6610f464d376a84a7766c118eeab20e6aae69b103d7035691b474f835715b1"
        )
        assert raw["signature"] == (
            "4bf56e16c1c7ce18ea7c235d8e1bab00650a08ea0ee81563d3a988edf0300d69"
        )
        command = self._verifier.verify(raw, now_ms=_NOW_MS)
        assert command.command_id == _COMMAND_ID
        assert command.payload["symbol"] == "EURUSD"
        assert command.manifest_digest == _MANIFEST_DIGEST
        assert command.control_plane_epoch == 7
        assert command.safety_epoch == 9

    def test_expired_and_overlong_commands_are_rejected(self) -> None:
        expired = _make_command(
            {
                "issued_at_ms": _NOW_MS - 120_000,
                "expires_at_ms": _NOW_MS - 60_000,
            }
        )
        with pytest.raises(CommandExpiredError, match="expired"):
            self._verifier.verify(expired, now_ms=_NOW_MS)

        overlong = _make_command({"expires_at_ms": _NOW_MS + 3_600_001})
        with pytest.raises(CommandExpiredError, match="too long"):
            self._verifier.verify(overlong, now_ms=_NOW_MS)

    def test_unauthenticated_expired_command_is_rejected_as_a_bad_signature(self) -> None:
        raw = _make_command(
            {
                "issued_at_ms": _NOW_MS - 120_000,
                "expires_at_ms": _NOW_MS - 60_000,
            }
        )
        raw["signature"] = "0" * 64

        with pytest.raises(CommandSignatureError, match="signature"):
            self._verifier.verify(raw, now_ms=_NOW_MS)

    def test_payload_tampering_is_rejected_before_execution(self) -> None:
        raw = _make_command()
        payload = raw["payload"]
        assert isinstance(payload, dict)
        payload["symbol"] = "GBPUSD"

        with pytest.raises(CommandSignatureError, match="payload digest"):
            self._verifier.verify(raw, now_ms=_NOW_MS)

    def test_epoch_target_and_manifest_tampering_break_the_signature(self) -> None:
        for field, value in (
            ("safety_epoch", 10),
            ("control_plane_epoch", 8),
            ("terminal_id", "55555555-5555-4555-8555-555555555555"),
        ):
            raw = _make_command()
            raw[field] = value
            with pytest.raises(CommandSignatureError, match="signature"):
                self._verifier.verify(raw, now_ms=_NOW_MS)

        raw = _make_command()
        raw["manifest_digest"] = "c" * 64
        with pytest.raises(CommandSignatureError, match="manifest digest"):
            self._verifier.verify(raw, now_ms=_NOW_MS)

    def test_unknown_fields_float_payloads_and_bad_algorithms_are_rejected(self) -> None:
        unknown = _make_command()
        unknown["executable_path"] = "C:\\Windows\\System32\\cmd.exe"
        with pytest.raises(CommandSignatureError, match="fields"):
            self._verifier.verify(unknown, now_ms=_NOW_MS)

        with pytest.raises(CommandSignatureError, match="safe integer"):
            _make_command({"payload": {"risk": 0.1}})

        algorithm = _make_command()
        algorithm["signature_algorithm"] = "HMAC-SHA256"
        with pytest.raises(CommandSignatureError, match="algorithm"):
            self._verifier.verify(algorithm, now_ms=_NOW_MS)

        key_id = _make_command()
        key_id["signing_key_id"] = "attacker-key"
        with pytest.raises(CommandSignatureError, match="signing_key_id"):
            self._verifier.verify(key_id, now_ms=_NOW_MS)

    def test_wrong_key_and_short_key_are_rejected(self) -> None:
        raw = _make_command()
        wrong_verifier = CommandVerifier("different-synthetic-signing-key-32-bytes")
        with pytest.raises(CommandSignatureError, match="signature"):
            wrong_verifier.verify(raw, now_ms=_NOW_MS)

        with pytest.raises(CommandSignatureError, match="too short"):
            CommandVerifier("short")


class TestCommandStore:
    def setup_method(self) -> None:
        self._tmp = tempfile.mkdtemp()

    def teardown_method(self) -> None:
        import shutil

        shutil.rmtree(self._tmp, ignore_errors=True)

    def _make_store(self) -> CompletedCommandStore:
        return CompletedCommandStore(self._tmp)

    def test_record_and_contains(self) -> None:
        store = self._make_store()
        assert not store.contains("cmd-001")
        store.record("cmd-001")
        assert store.contains("cmd-001")

    def test_multiple_commands(self) -> None:
        store = self._make_store()
        for index in range(5):
            store.record(f"cmd-{index:03d}")
        for index in range(5):
            assert store.contains(f"cmd-{index:03d}")
        assert not store.contains("cmd-999")

    def test_truncate(self) -> None:
        store = self._make_store()
        for index in range(15):
            store.record(f"cmd-{index:03d}")
        removed = store.truncate(max_lines=10)
        assert removed == 5
        assert store.contains("cmd-014")
        assert not store.contains("cmd-000")
