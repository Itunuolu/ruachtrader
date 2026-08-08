from __future__ import annotations

import importlib.util
import os
import platform
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from ruach_agent_common import StructuredLogger

from .demo_attestation import sign_demo_attestation
from .heartbeat import ApiClient
from .mt5_adapter import Mt5Adapter, Mt5RealAdapter


@dataclass(frozen=True, slots=True)
class IndependentVerifierSettings:
    api_base_url: str
    api_token: str
    verifier_id: str
    verifier_host_id: str
    signing_key: str
    lookup_key: str
    mt5_install_root: str | None
    poll_interval_seconds: float

    @classmethod
    def from_environment(
        cls,
        source: Mapping[str, str] | None = None,
    ) -> IndependentVerifierSettings:
        env = source if source is not None else os.environ
        api_base_url = env.get("API_BASE_URL", "http://127.0.0.1:3001").strip().rstrip("/")
        api_token = env.get("DEMO_VERIFIER_API_TOKEN", "")
        signing_key = env.get("INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY", "")
        lookup_key = env.get("ACCOUNT_ATTESTATION_LOOKUP_KEY", "")
        verifier_id = _uuid_setting(env, "INDEPENDENT_DEMO_VERIFIER_ID")
        verifier_host_id = _uuid_setting(env, "INDEPENDENT_DEMO_VERIFIER_HOST_ID")
        if verifier_id == verifier_host_id:
            raise ValueError("Verifier process and host identities must be distinct")
        if not api_base_url.startswith(("http://", "https://")):
            raise ValueError("API_BASE_URL is invalid")
        if len(api_token.encode("utf-8")) < 32:
            raise ValueError("DEMO_VERIFIER_API_TOKEN must contain at least 32 UTF-8 bytes")
        if len(signing_key.encode("utf-8")) < 32:
            raise ValueError(
                "INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY must contain at least 32 UTF-8 bytes"
            )
        if len(lookup_key.encode("utf-8")) < 32:
            raise ValueError("ACCOUNT_ATTESTATION_LOOKUP_KEY must contain at least 32 UTF-8 bytes")
        if len({api_token, signing_key, lookup_key}) != 3:
            raise ValueError("Verifier token, signing key, and lookup key must be distinct")
        poll_interval = float(env.get("DEMO_VERIFIER_POLL_INTERVAL_SECONDS", "5"))
        if poll_interval <= 0:
            raise ValueError("DEMO_VERIFIER_POLL_INTERVAL_SECONDS must be positive")
        return cls(
            api_base_url=api_base_url,
            api_token=api_token,
            verifier_id=verifier_id,
            verifier_host_id=verifier_host_id,
            signing_key=signing_key,
            lookup_key=lookup_key,
            mt5_install_root=env.get("MT5_INSTALL_ROOT", "").strip() or None,
            poll_interval_seconds=poll_interval,
        )


class IndependentDemoVerifier:
    def __init__(
        self,
        settings: IndependentVerifierSettings,
        adapter: Mt5Adapter,
        api: ApiClient | None = None,
    ) -> None:
        self._settings = settings
        self._adapter = adapter
        self._api = api or ApiClient(
            settings.api_base_url,
            settings.api_token,
            agent_id=settings.verifier_id,
        )

    def run_once(self) -> dict[str, Any] | None:
        challenge = self._api.claim_independent_demo_challenge()
        if challenge is None:
            return None
        self._validate_challenge_identity(challenge)
        account_number = _positive_integer(challenge, "accountNumber")
        password = _required_text(challenge, "password")
        server_name = _required_text(challenge, "serverName")
        initialized = False
        try:
            self._adapter.initialize(self._settings.mt5_install_root)
            initialized = True
            self._adapter.login(account_number, password, server_name)
            status = self._adapter.get_connection_status()
            envelope = sign_demo_attestation(
                challenge,
                status,
                self._settings.signing_key,
                self._settings.lookup_key,
            )
            return self._api.send_independent_demo_attestation(envelope)
        finally:
            password = ""
            if initialized:
                self._adapter.shutdown()

    def _validate_challenge_identity(self, challenge: Mapping[str, object]) -> None:
        if (
            challenge.get("sourceType") != "INDEPENDENT_VERIFIER"
            or challenge.get("sourceId") != self._settings.verifier_id
            or challenge.get("sourceHostId") != self._settings.verifier_host_id
        ):
            raise RuntimeError("Claimed challenge is bound to a different verifier")


def _resolve_real_adapter() -> Mt5Adapter:
    if platform.system() != "Windows":
        raise RuntimeError("Independent MT5 verification requires a separate Windows host")
    if importlib.util.find_spec("MetaTrader5") is None:
        raise RuntimeError("MetaTrader5 package is required for independent verification")
    return Mt5RealAdapter()


def _uuid_setting(env: Mapping[str, str], name: str) -> str:
    try:
        return str(UUID(env.get(name, "")))
    except ValueError as error:
        raise ValueError(f"{name} is invalid") from error


def _required_text(value: Mapping[str, object], key: str) -> str:
    found = value.get(key)
    if not isinstance(found, str) or not found:
        raise ValueError(f"Verifier challenge {key} is invalid")
    return found


def _positive_integer(value: Mapping[str, object], key: str) -> int:
    found = value.get(key)
    if isinstance(found, bool):
        raise ValueError(f"Verifier challenge {key} is invalid")
    if isinstance(found, int):
        result = found
    elif isinstance(found, str) and found.isdigit():
        result = int(found)
    else:
        raise ValueError(f"Verifier challenge {key} is invalid")
    if result < 1:
        raise ValueError(f"Verifier challenge {key} is invalid")
    return result


def main() -> None:
    settings = IndependentVerifierSettings.from_environment()
    logger = StructuredLogger("ruach-independent-demo-verifier")
    verifier = IndependentDemoVerifier(settings, _resolve_real_adapter())
    logger.info(
        "independent_demo_verifier_starting",
        {
            "verifierId": settings.verifier_id,
            "verifierHostId": settings.verifier_host_id,
        },
    )
    while True:
        try:
            result = verifier.run_once()
            if result is not None:
                logger.info(
                    "independent_demo_verification_submitted",
                    {
                        "accepted": bool(result.get("accepted", False)),
                        "verified": bool(result.get("verified", False)),
                    },
                )
        except KeyboardInterrupt:
            break
        except Exception as error:
            logger.error(
                "independent_demo_verification_failed",
                {"errorType": type(error).__name__},
            )
        time.sleep(settings.poll_interval_seconds)


if __name__ == "__main__":
    main()
