from __future__ import annotations

import base64
import binascii
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from urllib.parse import urlparse
from uuid import UUID


class AgentConfigurationError(ValueError):
    """Raised without echoing the invalid value."""


_DEFAULT_AGENT_PORT = 3101
_ALLOWED_LOG_LEVELS = frozenset({"debug", "info", "warn", "error"})
_SHA256 = re.compile(r"^[0-9a-f]{64}$")


@dataclass(frozen=True, slots=True)
class AgentSettings:
    service_name: str
    health_host: str
    health_port: int
    api_base_url: str
    log_level: str
    machine_identity_path: str
    poll_interval_seconds: float
    heartbeat_interval_seconds: float
    command_timeout_seconds: float
    max_retry_attempts: int
    deployment_root: str
    mt5_install_root: str | None
    agent_id: str | None
    host_control_configured: bool
    host_control_host_id: str | None
    host_control_authentication_key: bytes | None = field(repr=False)
    host_control_application_control_policy_sha256: str | None

    @classmethod
    def from_environment(
        cls,
        source: Mapping[str, str] | None = None,
    ) -> AgentSettings:
        env = source if source is not None else os.environ

        service_name = "ruach-terminal-agent"
        host = env.get("HEALTH_HOST", "127.0.0.1").strip()
        log_level = env.get("LOG_LEVEL", "info").strip().lower()
        port_text = env.get("HEALTH_PORT", str(_DEFAULT_AGENT_PORT)).strip()
        api_base = env.get("API_BASE_URL", "http://127.0.0.1:3001").strip().rstrip("/")
        environment = env.get("NODE_ENV", "development").strip().lower()
        machine_id_path = env.get("MACHINE_IDENTITY_PATH", "").strip()
        poll_interval = float(env.get("POLL_INTERVAL_SECONDS", "5").strip())
        heartbeat_interval = float(env.get("HEARTBEAT_INTERVAL_SECONDS", "15").strip())
        cmd_timeout = float(env.get("COMMAND_TIMEOUT_SECONDS", "300").strip())
        max_retry = int(env.get("MAX_RETRY_ATTEMPTS", "3").strip())
        deploy_root = env.get("DEPLOYMENT_ROOT", "").strip()
        mt5_root = env.get("MT5_INSTALL_ROOT", "").strip() or None
        agent_id = env.get("AGENT_ID", "").strip() or None
        host_control_host_id_value = env.get("HOST_CONTROL_HOST_ID", "").strip()
        host_control_key_value = env.get("HOST_CONTROL_AUTH_KEY_BASE64", "").strip()
        host_control_policy_digest_value = env.get(
            "HOST_CONTROL_APPLOCKER_POLICY_SHA256",
            "",
        ).strip()

        if not host:
            raise AgentConfigurationError("HEALTH_HOST is invalid")
        if log_level not in _ALLOWED_LOG_LEVELS:
            raise AgentConfigurationError("LOG_LEVEL is invalid")
        try:
            port = int(port_text)
        except ValueError as error:
            raise AgentConfigurationError("HEALTH_PORT is invalid") from error
        if not 1 <= port <= 65_535:
            raise AgentConfigurationError("HEALTH_PORT out of range")
        if environment not in {"development", "test", "production"}:
            raise AgentConfigurationError("NODE_ENV is invalid")
        api_url = urlparse(api_base)
        if api_url.scheme not in {"http", "https"} or not api_url.netloc:
            raise AgentConfigurationError("API_BASE_URL must be an HTTP or HTTPS URL")
        if environment == "production" and api_url.scheme != "https":
            raise AgentConfigurationError("API_BASE_URL must use HTTPS in production")
        if poll_interval <= 0:
            raise AgentConfigurationError("POLL_INTERVAL_SECONDS must be positive")
        if heartbeat_interval <= 0:
            raise AgentConfigurationError("HEARTBEAT_INTERVAL_SECONDS must be positive")
        if cmd_timeout <= 0:
            raise AgentConfigurationError("COMMAND_TIMEOUT_SECONDS must be positive")
        if max_retry < 0:
            raise AgentConfigurationError("MAX_RETRY_ATTEMPTS must be non-negative")
        if not deploy_root:
            raise AgentConfigurationError("DEPLOYMENT_ROOT is required")
        if not machine_id_path:
            raise AgentConfigurationError("MACHINE_IDENTITY_PATH is required")
        host_control_values = (
            host_control_host_id_value,
            host_control_key_value,
            host_control_policy_digest_value,
        )
        if any(host_control_values) and not all(host_control_values):
            raise AgentConfigurationError("Host-control client configuration is incomplete")

        host_control_host_id: str | None = None
        host_control_authentication_key: bytes | None = None
        if host_control_host_id_value:
            try:
                host_control_host_id = str(UUID(host_control_host_id_value))
            except ValueError as error:
                raise AgentConfigurationError("HOST_CONTROL_HOST_ID is invalid") from error
            try:
                host_control_authentication_key = base64.b64decode(
                    host_control_key_value,
                    validate=True,
                )
            except (binascii.Error, ValueError) as error:
                raise AgentConfigurationError("HOST_CONTROL_AUTH_KEY_BASE64 is invalid") from error
            if not 32 <= len(host_control_authentication_key) <= 64:
                raise AgentConfigurationError(
                    "HOST_CONTROL_AUTH_KEY_BASE64 has an invalid decoded length"
                )
            if not _SHA256.fullmatch(host_control_policy_digest_value):
                raise AgentConfigurationError("HOST_CONTROL_APPLOCKER_POLICY_SHA256 is invalid")

        return cls(
            service_name=service_name,
            health_host=host,
            health_port=port,
            api_base_url=api_base,
            log_level=log_level,
            machine_identity_path=machine_id_path,
            poll_interval_seconds=poll_interval,
            heartbeat_interval_seconds=heartbeat_interval,
            command_timeout_seconds=cmd_timeout,
            max_retry_attempts=max_retry,
            deployment_root=deploy_root,
            mt5_install_root=mt5_root,
            agent_id=agent_id,
            host_control_configured=host_control_host_id is not None,
            host_control_host_id=host_control_host_id,
            host_control_authentication_key=host_control_authentication_key,
            host_control_application_control_policy_sha256=(
                host_control_policy_digest_value or None
            ),
        )


ALLOWED_COMMAND_TYPES: frozenset[str] = frozenset(
    {
        "PROVISION",
        "INSTALL_EA",
        "START_EA",
        "STOP_EA",
        "RESTART_TERMINAL",
        "DISABLE_AUTOMATED_TRADING",
        "ENABLE_AUTOMATED_TRADING",
        "CANCEL_PENDING_ORDERS",
        "COLLECT_SNAPSHOT",
        "CLOSE_POSITION",
        "CLOSE_ALL",
        "TERMINATE_DEPLOYMENT",
    }
)

CAPABILITY_STATUS = "mt5-demo-runtime-manifest-safety-evidence-relay-ready-runtime-launch-blocked"
