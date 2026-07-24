from __future__ import annotations

import json
import re
import sys
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import TextIO
from uuid import UUID, uuid4

_correlation_id: ContextVar[str | None] = ContextVar("correlation_id", default=None)
_sensitive_key = re.compile(
    r"authorization|broker.*credential|cookie|encryption.*key|password|private.*key|"
    r"secret|signed.*url|token",
    re.IGNORECASE,
)


def _sanitize(value: object, key: str = "") -> object:
    if _sensitive_key.search(key):
        return "[REDACTED]"
    if isinstance(value, BaseException):
        return {"name": type(value).__name__, "message": "[REDACTED]"}
    if isinstance(value, Mapping):
        return {
            str(child_key): _sanitize(child_value, str(child_key))
            for child_key, child_value in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [_sanitize(entry, key) for entry in value]
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    return repr(value)


def normalize_correlation_id(candidate: str | None) -> str:
    if candidate:
        try:
            return str(UUID(candidate))
        except ValueError:
            pass
    return str(uuid4())


@contextmanager
def correlation_scope(candidate: str | None = None) -> Iterator[str]:
    correlation_id = normalize_correlation_id(candidate)
    token = _correlation_id.set(correlation_id)
    try:
        yield correlation_id
    finally:
        _correlation_id.reset(token)


class StructuredLogger:
    def __init__(self, service_name: str, stream: TextIO | None = None) -> None:
        self._service_name = service_name
        self._stream = stream if stream is not None else sys.stdout

    def info(self, body: str, attributes: Mapping[str, object] | None = None) -> None:
        self._write("INFO", body, attributes)

    def warn(self, body: str, attributes: Mapping[str, object] | None = None) -> None:
        self._write("WARN", body, attributes)

    def error(self, body: str, attributes: Mapping[str, object] | None = None) -> None:
        self._write("ERROR", body, attributes)

    def _write(
        self,
        severity: str,
        body: str,
        attributes: Mapping[str, object] | None,
    ) -> None:
        record = {
            "attributes": _sanitize(attributes or {}),
            "body": body,
            "correlation_id": _correlation_id.get(),
            "resource": {"service.name": self._service_name},
            "severity_text": severity,
            "timestamp": datetime.now(UTC).isoformat(),
        }
        self._stream.write(f"{json.dumps(record, separators=(',', ':'), sort_keys=True)}\n")
        self._stream.flush()
