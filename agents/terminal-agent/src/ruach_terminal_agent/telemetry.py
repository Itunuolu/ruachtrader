from __future__ import annotations

import hashlib
import hmac
from collections.abc import Mapping

from .command_poller import canonicalize_command_json

SCHEMA_VERSION = "RT-TELEMETRY-1"
SIGNATURE_ALGORITHM = "HMAC-SHA256-RT-TELEMETRY-1"
SIGNING_KEY_ID = "local-telemetry-hmac-v1"
AUTHENTICATION_DOMAIN = b"RT-TELEMETRY-1\x00"


def sign_telemetry_payload(
    payload: Mapping[str, object],
    signing_key: str,
) -> dict[str, object]:
    if len(signing_key.encode("utf-8")) < 32:
        raise ValueError("TELEMETRY_SIGNING_KEY must contain at least 32 UTF-8 bytes")
    canonical_payload = canonicalize_command_json(dict(payload))
    if len(canonical_payload.encode("utf-8")) > 1024 * 1024:
        raise ValueError("RT telemetry payload exceeds the size limit")
    payload_digest = hashlib.sha256(canonical_payload.encode("utf-8")).hexdigest()
    signature_payload = canonicalize_command_json(
        {
            "captured_at": payload["capturedAt"],
            "deployment_id": payload["deploymentId"],
            "payload_digest": payload_digest,
            "schema_version": SCHEMA_VERSION,
            "sequence": payload["sequence"],
            "signature_algorithm": SIGNATURE_ALGORITHM,
            "signing_key_id": SIGNING_KEY_ID,
            "terminal_id": payload["terminalInstanceId"],
        }
    )
    signature = hmac.new(
        signing_key.encode("utf-8"),
        AUTHENTICATION_DOMAIN + signature_payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return {
        "payload": dict(payload),
        "payloadDigest": payload_digest,
        "signatureAlgorithm": SIGNATURE_ALGORITHM,
        "signingKeyId": SIGNING_KEY_ID,
        "signature": signature,
    }
