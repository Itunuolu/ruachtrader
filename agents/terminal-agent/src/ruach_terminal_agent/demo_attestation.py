from __future__ import annotations

import hashlib
import hmac
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta

from .command_poller import canonicalize_command_json
from .mt5_adapter import Mt5ConnectionStatus

SCHEMA_VERSION = "RT-DEMO-ATTESTATION-1"
SIGNATURE_ALGORITHM = "HMAC-SHA256-RT-DEMO-ATTESTATION-1"
ASSIGNED_KEY_ID = "local-demo-terminal-hmac-v1"
INDEPENDENT_KEY_ID = "local-demo-verifier-hmac-v1"
ASSIGNED_DOMAIN = b"RT-DEMO-ATTESTATION-1:ASSIGNED_TERMINAL\x00"
INDEPENDENT_DOMAIN = b"RT-DEMO-ATTESTATION-1:INDEPENDENT_VERIFIER\x00"
CAPABILITY_PROFILE = "DERIV_MT5_HEDGING_DEMO_V1"
ACCOUNT_LOOKUP_DOMAIN = b"RT-DEMO-ACCOUNT-LOOKUP-1\x00"


def compute_account_login_digest(account_number: int, lookup_key: str) -> str:
    if account_number < 1:
        raise ValueError("MT5 account number is invalid")
    if len(lookup_key.encode("utf-8")) < 32:
        raise ValueError("ACCOUNT_ATTESTATION_LOOKUP_KEY must contain at least 32 UTF-8 bytes")
    return hmac.new(
        lookup_key.encode("utf-8"),
        ACCOUNT_LOOKUP_DOMAIN + str(account_number).encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def sign_demo_attestation(
    challenge: Mapping[str, object],
    status: Mt5ConnectionStatus,
    signing_key: str,
    lookup_key: str,
    *,
    observed_at: datetime | None = None,
) -> dict[str, object]:
    if len(signing_key.encode("utf-8")) < 32:
        raise ValueError("Demo attestation signing key must contain at least 32 UTF-8 bytes")
    source_type = challenge.get("sourceType")
    if source_type not in {"ASSIGNED_TERMINAL", "INDEPENDENT_VERIFIER"}:
        raise ValueError("Demo attestation source type is invalid")
    if status.account_number is None:
        raise ValueError("MT5 account identity is unavailable")
    observed = observed_at or datetime.now(UTC)
    if observed.tzinfo is None:
        raise ValueError("Demo attestation time must be timezone-aware")
    challenge_expiry = _required_datetime(challenge, "expiresAt")
    valid_until = min(observed + timedelta(seconds=25), challenge_expiry)
    if valid_until <= observed:
        raise ValueError("Demo attestation challenge is expired")

    payload: dict[str, object] = {
        "schemaVersion": SCHEMA_VERSION,
        "challengeId": _required_text(challenge, "challengeId"),
        "challengeNonce": _required_text(challenge, "challengeNonce"),
        "sourceType": source_type,
        "sourceId": _required_text(challenge, "sourceId"),
        "sourceHostId": _required_text(challenge, "sourceHostId"),
        "accountId": _required_text(challenge, "accountId"),
        "deploymentId": _required_text(challenge, "deploymentId"),
        "terminalInstanceId": _required_text(challenge, "terminalInstanceId"),
        "serverName": status.server or "UNKNOWN",
        "brokerName": status.broker or "UNKNOWN",
        "accountLoginDigest": compute_account_login_digest(
            status.account_number,
            lookup_key,
        ),
        "environmentType": "DEMO" if status.is_demo else "UNKNOWN",
        "tradeMode": "DEMO" if status.is_demo else "UNKNOWN",
        "accountMode": status.account_mode or "UNKNOWN",
        "currency": status.account_currency or "UNKNOWN",
        "capabilityProfile": CAPABILITY_PROFILE,
        "connected": status.connected,
        "telemetrySequence": _required_positive_integer(challenge, "telemetrySequence"),
        "telemetryDigest": _required_text(challenge, "telemetryDigest"),
        "observedAt": _format_datetime(observed),
        "validUntil": _format_datetime(valid_until),
    }
    canonical_payload = canonicalize_command_json(payload)
    payload_digest = hashlib.sha256(canonical_payload.encode("utf-8")).hexdigest()
    key_id = ASSIGNED_KEY_ID if source_type == "ASSIGNED_TERMINAL" else INDEPENDENT_KEY_ID
    signature_payload = canonicalize_command_json(
        {
            "account_id": payload["accountId"],
            "challenge_id": payload["challengeId"],
            "deployment_id": payload["deploymentId"],
            "observed_at": payload["observedAt"],
            "payload_digest": payload_digest,
            "schema_version": SCHEMA_VERSION,
            "signature_algorithm": SIGNATURE_ALGORITHM,
            "signing_key_id": key_id,
            "source_host_id": payload["sourceHostId"],
            "source_id": payload["sourceId"],
            "source_type": source_type,
            "terminal_instance_id": payload["terminalInstanceId"],
        }
    )
    domain = ASSIGNED_DOMAIN if source_type == "ASSIGNED_TERMINAL" else INDEPENDENT_DOMAIN
    signature = hmac.new(
        signing_key.encode("utf-8"),
        domain + signature_payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return {
        "payload": payload,
        "payloadDigest": payload_digest,
        "signatureAlgorithm": SIGNATURE_ALGORITHM,
        "signingKeyId": key_id,
        "signature": signature,
    }


def _required_text(value: Mapping[str, object], key: str) -> str:
    found = value.get(key)
    if not isinstance(found, str) or not found:
        raise ValueError(f"Demo attestation challenge {key} is invalid")
    return found


def _required_positive_integer(value: Mapping[str, object], key: str) -> int:
    found = value.get(key)
    if isinstance(found, bool) or not isinstance(found, int) or found < 1:
        raise ValueError(f"Demo attestation challenge {key} is invalid")
    return found


def _required_datetime(value: Mapping[str, object], key: str) -> datetime:
    raw = _required_text(value, key)
    try:
        result = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError(f"Demo attestation challenge {key} is invalid") from error
    if result.tzinfo is None:
        raise ValueError(f"Demo attestation challenge {key} is invalid")
    return result.astimezone(UTC)


def _format_datetime(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
