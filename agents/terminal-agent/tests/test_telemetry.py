from __future__ import annotations

from ruach_terminal_agent.telemetry import sign_telemetry_payload


def test_signs_deterministic_telemetry_envelope() -> None:
    payload = {
        "schemaVersion": "RT-TELEMETRY-1",
        "terminalInstanceId": "33333333-3333-4333-8333-333333333333",
        "deploymentId": "22222222-2222-4222-8222-222222222222",
        "sequence": 7,
        "capturedAt": "2030-01-01T00:00:00.000Z",
        "isDemo": True,
        "account": {"balance": "10000.50"},
    }
    envelope = sign_telemetry_payload(payload, "t" * 32)

    assert envelope["payload"] == payload
    assert envelope["payloadDigest"] == (
        "9164747767cc283cdcf1f5d2df22d9441660f8062eea37f84c8ca0f23cb94e77"
    )
    assert envelope["signature"] == (
        "77e20845783efff115f6c6fb81eef19db1fe816b3714047872697a532a97bb23"
    )
