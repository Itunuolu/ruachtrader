from __future__ import annotations

import json
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Final

from .environment import FoundationSettings
from .logging import StructuredLogger, correlation_scope

_CONTENT_TYPE: Final = "application/json; charset=utf-8"


class _HealthHandler(BaseHTTPRequestHandler):
    server_version = "RuachFoundationHealth"
    sys_version = ""

    def do_GET(self) -> None:
        incoming_correlation_id = self.headers.get("x-correlation-id")
        with correlation_scope(incoming_correlation_id) as correlation_id:
            if self.path == "/health/live":
                self._write(HTTPStatus.OK, {"status": "live"}, correlation_id)
                return
            if self.path == "/health/ready":
                self._write(HTTPStatus.OK, {"status": "ready"}, correlation_id)
                return
            self._write(HTTPStatus.NOT_FOUND, {"status": "not_found"}, correlation_id)

    def log_message(self, format: str, *args: object) -> None:
        del format, args

    def _write(self, status: HTTPStatus, body: dict[str, str], correlation_id: str) -> None:
        encoded = json.dumps(body, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(encoded)))
        self.send_header("content-type", _CONTENT_TYPE)
        self.send_header("x-correlation-id", correlation_id)
        self.end_headers()
        self.wfile.write(encoded)


def run_health_server(settings: FoundationSettings, logger: StructuredLogger) -> None:
    server = ThreadingHTTPServer((settings.health_host, settings.health_port), _HealthHandler)
    logger.info("service_started", {"port": settings.health_port})
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("service_stopping")
    finally:
        server.server_close()
