from __future__ import annotations

from datetime import UTC, datetime

from ruach_terminal_agent.demo_attestation import (
    compute_account_login_digest,
    sign_demo_attestation,
)
from ruach_terminal_agent.mt5_adapter import Mt5ConnectionStatus


def _status(*, is_demo: bool = True) -> Mt5ConnectionStatus:
    return Mt5ConnectionStatus(
        connected=True,
        account_number=12345678,
        account_currency="USD",
        account_balance=10000.0,
        account_equity=10000.0,
        account_margin=0.0,
        account_margin_free=10000.0,
        account_margin_level=0.0,
        server="Deriv-Demo",
        broker="Deriv",
        is_demo=is_demo,
        trade_allowed=True,
        automated_trading_enabled=False,
        account_mode="HEDGING",
    )


def _challenge(source_type: str) -> dict[str, object]:
    assigned = source_type == "ASSIGNED_TERMINAL"
    return {
        "challengeId": "77777777-7777-4777-8777-777777777777",
        "challengeNonce": "challenge_nonce_value_with_at_least_32_chars",
        "sourceType": source_type,
        "sourceId": (
            "33333333-3333-4333-8333-333333333333"
            if assigned
            else "55555555-5555-4555-8555-555555555555"
        ),
        "sourceHostId": (
            "44444444-4444-4444-8444-444444444444"
            if assigned
            else "66666666-6666-4666-8666-666666666666"
        ),
        "accountId": "11111111-1111-4111-8111-111111111111",
        "deploymentId": "22222222-2222-4222-8222-222222222222",
        "terminalInstanceId": "33333333-3333-4333-8333-333333333333",
        "telemetrySequence": 8,
        "telemetryDigest": "a" * 64,
        "expiresAt": "2030-01-01T00:01:00.000Z",
    }


def test_signs_purpose_separated_assigned_attestation() -> None:
    envelope = sign_demo_attestation(
        _challenge("ASSIGNED_TERMINAL"),
        _status(),
        "assigned-demo-attestation-test-key-0001",
        "account-lookup-test-key-with-32-bytes",
        observed_at=datetime(2030, 1, 1, tzinfo=UTC),
    )

    assert envelope["signingKeyId"] == "local-demo-terminal-hmac-v1"
    assert envelope["payloadDigest"] == (
        "12a086a31087565e39486504c7bfa768b203f0d61ee31f4de55b68b9c82894ec"
    )
    assert envelope["signature"] == (
        "01aa4b9d178b0442b722683ffaf4f11818616d8cd84ddd01535c9dd0f89ae424"
    )
    payload = envelope["payload"]
    assert isinstance(payload, dict)
    assert payload["environmentType"] == "DEMO"
    assert payload["tradeMode"] == "DEMO"
    assert payload["accountMode"] == "HEDGING"
    assert payload["accountLoginDigest"] == compute_account_login_digest(
        12345678,
        "account-lookup-test-key-with-32-bytes",
    )


def test_does_not_mislabel_non_demo_observation() -> None:
    envelope = sign_demo_attestation(
        _challenge("INDEPENDENT_VERIFIER"),
        _status(is_demo=False),
        "independent-demo-attestation-key-0002",
        "account-lookup-test-key-with-32-bytes",
        observed_at=datetime(2030, 1, 1, tzinfo=UTC),
    )
    payload = envelope["payload"]
    assert isinstance(payload, dict)
    assert payload["environmentType"] == "UNKNOWN"
    assert payload["tradeMode"] == "UNKNOWN"
    assert envelope["signingKeyId"] == "local-demo-verifier-hmac-v1"
