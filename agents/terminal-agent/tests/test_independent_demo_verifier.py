from __future__ import annotations

from typing import Any

from ruach_terminal_agent.independent_demo_verifier import (
    IndependentDemoVerifier,
    IndependentVerifierSettings,
)
from ruach_terminal_agent.mt5_adapter import FakeMt5Adapter


class StubApi:
    def __init__(self) -> None:
        self.submitted: dict[str, object] | None = None

    def claim_independent_demo_challenge(self) -> dict[str, Any]:
        return {
            "challengeId": "77777777-7777-4777-8777-777777777777",
            "challengeNonce": "challenge_nonce_value_with_at_least_32_chars",
            "sourceType": "INDEPENDENT_VERIFIER",
            "sourceId": "55555555-5555-4555-8555-555555555555",
            "sourceHostId": "66666666-6666-4666-8666-666666666666",
            "accountId": "11111111-1111-4111-8111-111111111111",
            "deploymentId": "22222222-2222-4222-8222-222222222222",
            "terminalInstanceId": "33333333-3333-4333-8333-333333333333",
            "telemetrySequence": 8,
            "telemetryDigest": "a" * 64,
            "serverName": "Deriv-Demo",
            "brokerName": "Deriv",
            "accountNumber": "12345678",
            "password": "synthetic-demo-password",
            "expiresAt": "2030-01-01T00:01:00.000Z",
        }

    def send_independent_demo_attestation(
        self,
        envelope: dict[str, object],
    ) -> dict[str, Any]:
        self.submitted = envelope
        return {"accepted": True, "verified": True}


def _settings() -> IndependentVerifierSettings:
    return IndependentVerifierSettings.from_environment(
        {
            "API_BASE_URL": "https://api.invalid",
            "DEMO_VERIFIER_API_TOKEN": "verifier-api-token-with-32-bytes-0001",
            "INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY": ("independent-demo-attestation-key-0002"),
            "ACCOUNT_ATTESTATION_LOOKUP_KEY": "account-lookup-test-key-with-32-bytes",
            "INDEPENDENT_DEMO_VERIFIER_ID": "55555555-5555-4555-8555-555555555555",
            "INDEPENDENT_DEMO_VERIFIER_HOST_ID": ("66666666-6666-4666-8666-666666666666"),
        }
    )


def test_logs_in_read_only_and_submits_actual_mt5_observation() -> None:
    adapter = FakeMt5Adapter()
    api = StubApi()
    verifier = IndependentDemoVerifier(_settings(), adapter, api=api)  # type: ignore[arg-type]

    result = verifier.run_once()

    assert result == {"accepted": True, "verified": True}
    assert adapter.shutdown_called
    assert api.submitted is not None
    payload = api.submitted["payload"]
    assert isinstance(payload, dict)
    assert payload["sourceType"] == "INDEPENDENT_VERIFIER"
    assert payload["serverName"] == "Deriv-Demo"
    assert payload["environmentType"] == "DEMO"


def test_refuses_a_challenge_bound_to_another_verifier() -> None:
    adapter = FakeMt5Adapter()
    api = StubApi()
    challenge = api.claim_independent_demo_challenge()
    challenge["sourceHostId"] = "99999999-9999-4999-8999-999999999999"
    api.claim_independent_demo_challenge = lambda: challenge  # type: ignore[method-assign]
    verifier = IndependentDemoVerifier(_settings(), adapter, api=api)  # type: ignore[arg-type]

    try:
        verifier.run_once()
    except RuntimeError as error:
        assert "different verifier" in str(error)
    else:
        raise AssertionError("Expected the verifier identity binding to fail")
    assert api.submitted is None
