from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

_ALLOWED_LOG_LEVELS = frozenset({"debug", "info", "warn", "error"})


class EnvironmentValidationError(ValueError):
    """Raised without echoing an environment value."""


@dataclass(frozen=True, slots=True)
class FoundationSettings:
    service_name: str
    health_host: str
    health_port: int
    log_level: str

    @classmethod
    def from_environment(
        cls,
        *,
        service_name: str,
        default_port: int,
        source: Mapping[str, str] | None = None,
    ) -> FoundationSettings:
        environment = source if source is not None else os.environ
        host = environment.get("HEALTH_HOST", "127.0.0.1").strip()
        log_level = environment.get("LOG_LEVEL", "info").strip().lower()
        port_text = environment.get("HEALTH_PORT", str(default_port)).strip()

        if not host:
            raise EnvironmentValidationError("HEALTH_HOST is invalid")
        if log_level not in _ALLOWED_LOG_LEVELS:
            raise EnvironmentValidationError("LOG_LEVEL is invalid")
        try:
            port = int(port_text)
        except ValueError as error:
            raise EnvironmentValidationError("HEALTH_PORT is invalid") from error
        if not 1 <= port <= 65_535:
            raise EnvironmentValidationError("HEALTH_PORT is invalid")

        return cls(
            service_name=service_name,
            health_host=host,
            health_port=port,
            log_level=log_level,
        )
