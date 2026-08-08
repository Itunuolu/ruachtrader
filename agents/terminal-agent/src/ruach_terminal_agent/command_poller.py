from __future__ import annotations

import hashlib
import hmac
import json
import re
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from .config import ALLOWED_COMMAND_TYPES

_SCHEMA_VERSION = "RT-CMD-1"
_SIGNATURE_ALGORITHM = "HMAC-SHA256-RT-CMD-1"
_SIGNING_KEY_ID = "local-hmac-v1"
_AUTHENTICATION_DOMAIN = b"RT-CMD-1\x00"
_MAX_SAFE_INTEGER = (1 << 53) - 1
_MAX_PAYLOAD_BYTES = 16 * 1024
_MAX_CANONICAL_DEPTH = 32
_MAX_COMMAND_LIFETIME_MS = 3_600_000
_MAX_CLOCK_SKEW_MS = 5_000
_PAYLOAD_KEY = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,63}$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_SIGNATURE = re.compile(r"^[0-9a-f]{64}$")
_IDEMPOTENCY_KEY = re.compile(r"^[A-Za-z0-9._:-]{1,256}$")
_RAW_KEYS = frozenset(
    {
        "schema_version",
        "command_id",
        "command_type",
        "deployment_id",
        "terminal_id",
        "issued_at_ms",
        "expires_at_ms",
        "payload",
        "payload_digest",
        "manifest_digest",
        "control_plane_epoch",
        "safety_epoch",
        "nonce",
        "idempotency_key",
        "signature_algorithm",
        "signing_key_id",
        "signature",
    }
)


@dataclass(frozen=True, slots=True)
class SignedCommand:
    command_id: str
    command_type: str
    deployment_id: str
    terminal_id: str
    issued_at_ms: int
    expires_at_ms: int
    payload: dict[str, Any]
    payload_digest: str
    manifest_digest: str | None
    control_plane_epoch: int
    safety_epoch: int
    nonce: str
    idempotency_key: str | None
    signature_algorithm: str
    signing_key_id: str
    signature: str


class CommandSignatureError(ValueError):
    """Raised when a command envelope is malformed or unauthenticated."""


class CommandExpiredError(ValueError):
    """Raised when a command is outside its bounded validity window."""


class CommandReplayError(ValueError):
    """Raised when a command has already been processed."""


class CommandBindingError(ValueError):
    """Raised when a command is bound to a different terminal or deployment."""


def _required_uuid(value: object, field: str) -> str:
    if not isinstance(value, str):
        raise CommandSignatureError(f"{field} is invalid")
    try:
        return str(UUID(value))
    except ValueError as exc:
        raise CommandSignatureError(f"{field} is invalid") from exc


def _required_safe_integer(value: object, field: str, *, positive: bool = False) -> int:
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value < 0
        or value > _MAX_SAFE_INTEGER
        or (positive and value == 0)
    ):
        raise CommandSignatureError(f"{field} is invalid")
    return value


def _validate_unicode_scalar(value: str, field: str) -> None:
    if any(0xD800 <= ord(character) <= 0xDFFF for character in value):
        raise CommandSignatureError(f"{field} contains invalid Unicode")


def _canonicalize(
    value: object,
    *,
    path: str,
    depth: int,
    ancestors: set[int],
) -> str:
    if depth > _MAX_CANONICAL_DEPTH:
        raise CommandSignatureError("RT command JSON exceeds the maximum depth")
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        _validate_unicode_scalar(value, path)
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, int):
        if abs(value) > _MAX_SAFE_INTEGER:
            raise CommandSignatureError(f"{path} must be a safe integer")
        return str(value)
    if isinstance(value, float):
        raise CommandSignatureError(f"{path} must be a safe integer")
    if not isinstance(value, (dict, list)):
        raise CommandSignatureError(f"{path} contains an unsupported JSON value")

    identity = id(value)
    if identity in ancestors:
        raise CommandSignatureError("RT command JSON cannot contain a cycle")
    ancestors.add(identity)
    try:
        if isinstance(value, list):
            return (
                "["
                + ",".join(
                    _canonicalize(
                        entry,
                        path=f"{path}[{index}]",
                        depth=depth + 1,
                        ancestors=ancestors,
                    )
                    for index, entry in enumerate(value)
                )
                + "]"
            )

        keys = sorted(value)
        if any(not isinstance(key, str) or not _PAYLOAD_KEY.fullmatch(key) for key in keys):
            raise CommandSignatureError(f"{path} contains an invalid object key")
        entries: list[str] = []
        for key in keys:
            encoded_key = json.dumps(key, ensure_ascii=False, separators=(",", ":"))
            encoded_value = _canonicalize(
                value[key],
                path=f"{path}.{key}",
                depth=depth + 1,
                ancestors=ancestors,
            )
            entries.append(f"{encoded_key}:{encoded_value}")
        return "{" + ",".join(entries) + "}"
    finally:
        ancestors.remove(identity)


def canonicalize_command_json(value: object) -> str:
    return _canonicalize(value, path="payload", depth=0, ancestors=set())


def command_payload_digest(payload: Mapping[str, object]) -> str:
    canonical = canonicalize_command_json(dict(payload))
    encoded = canonical.encode("utf-8")
    if len(encoded) > _MAX_PAYLOAD_BYTES:
        raise CommandSignatureError("RT command payload exceeds the size limit")
    return hashlib.sha256(encoded).hexdigest()


def _manifest_digest(payload: Mapping[str, object]) -> str | None:
    value = payload.get("runtimeManifestDigest")
    if value is None:
        return None
    if not isinstance(value, str) or not _SHA256.fullmatch(value):
        raise CommandSignatureError("runtimeManifestDigest is invalid")
    return value


class CommandVerifier:
    def __init__(self, signing_key: str) -> None:
        self._key = signing_key.encode("utf-8")
        if len(self._key) < 32:
            raise CommandSignatureError("Command signing key is too short")

    def verify(
        self,
        raw: dict[str, Any],
        *,
        now_ms: int | None = None,
    ) -> SignedCommand:
        if frozenset(raw) != _RAW_KEYS:
            raise CommandSignatureError("RT command fields are invalid")
        if raw.get("schema_version") != _SCHEMA_VERSION:
            raise CommandSignatureError("RT command schema is unsupported")
        command_type = raw.get("command_type")
        if not isinstance(command_type, str) or command_type not in ALLOWED_COMMAND_TYPES:
            raise CommandSignatureError("command_type is unsupported")
        payload = raw.get("payload")
        if not isinstance(payload, dict):
            raise CommandSignatureError("payload must be an object")
        payload_digest = raw.get("payload_digest")
        if not isinstance(payload_digest, str) or not _SHA256.fullmatch(payload_digest):
            raise CommandSignatureError("payload_digest is invalid")
        observed_payload_digest = command_payload_digest(payload)
        if not hmac.compare_digest(payload_digest, observed_payload_digest):
            raise CommandSignatureError("Command payload digest mismatch")

        manifest_digest = raw.get("manifest_digest")
        if manifest_digest is not None and (
            not isinstance(manifest_digest, str) or not _SHA256.fullmatch(manifest_digest)
        ):
            raise CommandSignatureError("manifest_digest is invalid")
        if manifest_digest != _manifest_digest(payload):
            raise CommandSignatureError("Command manifest digest mismatch")

        signature_algorithm = raw.get("signature_algorithm")
        if signature_algorithm != _SIGNATURE_ALGORITHM:
            raise CommandSignatureError("Command signature algorithm is unsupported")
        signing_key_id = raw.get("signing_key_id")
        if signing_key_id != _SIGNING_KEY_ID:
            raise CommandSignatureError("signing_key_id is unsupported")
        signature = raw.get("signature")
        if not isinstance(signature, str) or not _SIGNATURE.fullmatch(signature):
            raise CommandSignatureError("signature is invalid")
        idempotency_key = raw.get("idempotency_key")
        if idempotency_key is not None and (
            not isinstance(idempotency_key, str) or not _IDEMPOTENCY_KEY.fullmatch(idempotency_key)
        ):
            raise CommandSignatureError("idempotency_key is invalid")

        issued_at_ms = _required_safe_integer(
            raw.get("issued_at_ms"), "issued_at_ms", positive=True
        )
        expires_at_ms = _required_safe_integer(
            raw.get("expires_at_ms"),
            "expires_at_ms",
            positive=True,
        )
        cmd = SignedCommand(
            command_id=_required_uuid(raw.get("command_id"), "command_id"),
            command_type=command_type,
            deployment_id=_required_uuid(raw.get("deployment_id"), "deployment_id"),
            terminal_id=_required_uuid(raw.get("terminal_id"), "terminal_id"),
            issued_at_ms=issued_at_ms,
            expires_at_ms=expires_at_ms,
            payload=payload,
            payload_digest=payload_digest,
            manifest_digest=manifest_digest,
            control_plane_epoch=_required_safe_integer(
                raw.get("control_plane_epoch"),
                "control_plane_epoch",
            ),
            safety_epoch=_required_safe_integer(raw.get("safety_epoch"), "safety_epoch"),
            nonce=_required_uuid(raw.get("nonce"), "nonce"),
            idempotency_key=idempotency_key,
            signature_algorithm=signature_algorithm,
            signing_key_id=signing_key_id,
            signature=signature,
        )

        expected = hmac.new(
            self._key,
            _AUTHENTICATION_DOMAIN + self._build_message(cmd),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, cmd.signature):
            raise CommandSignatureError("Command signature mismatch")

        if expires_at_ms <= issued_at_ms:
            raise CommandExpiredError("Command lifetime is invalid")
        if expires_at_ms - issued_at_ms > _MAX_COMMAND_LIFETIME_MS:
            raise CommandExpiredError("Command lifetime is too long")
        observed_at_ms = now_ms if now_ms is not None else int(time.time() * 1000)
        if issued_at_ms > observed_at_ms + _MAX_CLOCK_SKEW_MS:
            raise CommandExpiredError("Command is not yet valid")
        if expires_at_ms < observed_at_ms - _MAX_CLOCK_SKEW_MS:
            raise CommandExpiredError("Command has expired")
        return cmd

    def _build_message(self, cmd: SignedCommand) -> bytes:
        return canonicalize_command_json(
            {
                "command_id": cmd.command_id,
                "command_type": cmd.command_type,
                "control_plane_epoch": cmd.control_plane_epoch,
                "deployment_id": cmd.deployment_id,
                "expires_at_ms": cmd.expires_at_ms,
                "idempotency_key": cmd.idempotency_key,
                "issued_at_ms": cmd.issued_at_ms,
                "manifest_digest": cmd.manifest_digest,
                "nonce": cmd.nonce,
                "payload_digest": cmd.payload_digest,
                "safety_epoch": cmd.safety_epoch,
                "schema_version": _SCHEMA_VERSION,
                "signature_algorithm": cmd.signature_algorithm,
                "signing_key_id": cmd.signing_key_id,
                "terminal_id": cmd.terminal_id,
            }
        ).encode("utf-8")


class CommandHandler:
    def __init__(
        self,
        completed_store: Callable[[], bool],
        record_completed: Callable[[str], None],
        verifier: CommandVerifier,
        current_terminal_id: str,
        current_deployment_id: str | None = None,
    ) -> None:
        self._is_completed = completed_store
        self._record = record_completed
        self._verifier = verifier
        self._terminal_id = current_terminal_id
        self._deployment_id = current_deployment_id

    def accept(self, raw: dict[str, Any]) -> SignedCommand:
        cmd = self._verifier.verify(raw)

        if cmd.terminal_id != self._terminal_id:
            raise CommandBindingError(
                f"Command targets terminal {cmd.terminal_id}, this agent is {self._terminal_id}"
            )

        if self._deployment_id is not None and cmd.deployment_id != self._deployment_id:
            raise CommandBindingError(
                f"Command targets deployment {cmd.deployment_id}, "
                f"this agent has {self._deployment_id}"
            )

        if self._is_completed() and self._is_completed():
            if cmd.idempotency_key and self._is_completed():
                pass
            if self._is_completed():
                raise CommandReplayError(f"Command {cmd.command_id} already processed")

        return cmd

    def mark_completed(self, command_id: str) -> None:
        self._record(command_id)
