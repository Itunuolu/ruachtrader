import http.server
import os
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from ruach_terminal_agent.artifact_download import (
    ArtifactDownloadError,
    download_artifact,
)

BODY = b"MZ" + b"\x00" * 254
# A presigned URL is a bearer credential; no error may echo it.
SECRET_QUERY = "X-Amz-Signature=synthetic-signature-value"


class _Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/small.ex5":
            self._respond(200, BODY)
        elif path == "/declared-large.ex5":
            self._respond(200, b"x" * 4096)
        elif path == "/redirect.ex5":
            self.send_response(302)
            self.send_header("Location", "/small.ex5")
            self.send_header("Content-Length", "0")
            self._finish(b"")
        elif path == "/slow.ex5":
            time.sleep(1.0)
            self._respond(200, BODY)
        elif path == "/drip.ex5":
            self.send_response(200)
            self.send_header("Content-Length", str(8 * 70_000))
            self._finish(b"")
            for _ in range(8):
                time.sleep(0.05)
                try:
                    self.wfile.write(b"x" * 70_000)
                    self.wfile.flush()
                except OSError:
                    return
        else:
            self._respond(404, b"")

    def _respond(self, code: int, body: bytes) -> None:
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self._finish(body)

    def _finish(self, body: bytes) -> None:
        self.end_headers()
        try:
            self.wfile.write(body)
            self.wfile.flush()
        except OSError:
            return

    def log_message(self, format: str, *args: object) -> None:
        return


@pytest.fixture
def server() -> Iterator[str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    httpd.daemon_threads = True
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}"
    finally:
        httpd.shutdown()
        httpd.server_close()


def _error(call: Callable[[], object]) -> str:
    with pytest.raises(ArtifactDownloadError) as caught:
        call()
    return str(caught.value)


def test_fetches_the_artifact_and_returns_its_path(server: str, tmp_path: Path) -> None:
    local = download_artifact(f"{server}/small.ex5?{SECRET_QUERY}", str(tmp_path))

    assert local == str(tmp_path / "small.ex5")
    with open(local, "rb") as fetched:
        assert fetched.read() == BODY
    assert sorted(os.listdir(tmp_path)) == ["small.ex5"]


def test_refuses_a_redirect_and_leaves_nothing_behind(server: str, tmp_path: Path) -> None:
    message = _error(lambda: download_artifact(f"{server}/redirect.ex5", str(tmp_path)))

    assert "HTTP status 302" in message
    assert SECRET_QUERY not in message
    assert os.listdir(tmp_path) == []


def test_refuses_a_declared_size_over_the_limit(server: str, tmp_path: Path) -> None:
    message = _error(
        lambda: download_artifact(f"{server}/declared-large.ex5", str(tmp_path), max_bytes=1024)
    )

    assert message == "Artifact exceeds the download size limit"
    assert os.listdir(tmp_path) == []


def test_refuses_a_stream_that_grows_past_the_limit(server: str, tmp_path: Path) -> None:
    message = _error(
        lambda: download_artifact(f"{server}/drip.ex5", str(tmp_path), max_bytes=100_000)
    )

    assert message == "Artifact exceeds the download size limit"
    assert os.listdir(tmp_path) == []


def test_stops_a_download_that_outlives_its_time_limit(server: str, tmp_path: Path) -> None:
    # The first reading sets the deadline; every later reading is far past it.
    readings = iter([0.0])

    def clock() -> float:
        return next(readings, 1_000_000.0)

    message = _error(lambda: download_artifact(f"{server}/small.ex5", str(tmp_path), clock=clock))

    assert message == "Artifact download exceeded its time limit"
    assert os.listdir(tmp_path) == []


def test_fails_when_the_server_stalls(server: str, tmp_path: Path) -> None:
    started = time.monotonic()
    message = _error(
        lambda: download_artifact(f"{server}/slow.ex5", str(tmp_path), timeout_seconds=0.3)
    )

    assert message == "Artifact download failed (TimeoutError)"
    assert time.monotonic() - started < 0.9
    assert os.listdir(tmp_path) == []


def test_reports_an_http_failure_by_status_only(server: str, tmp_path: Path) -> None:
    message = _error(
        lambda: download_artifact(f"{server}/missing.ex5?{SECRET_QUERY}", str(tmp_path))
    )

    assert message == "Artifact download failed with HTTP status 404"
    assert SECRET_QUERY not in message


def test_keeps_the_earlier_file_when_the_download_fails(server: str, tmp_path: Path) -> None:
    existing = tmp_path / "declared-large.ex5"
    existing.write_bytes(b"earlier")

    _error(lambda: download_artifact(f"{server}/declared-large.ex5", str(tmp_path), max_bytes=16))

    assert existing.read_bytes() == b"earlier"
    assert sorted(os.listdir(tmp_path)) == ["declared-large.ex5"]


@pytest.mark.parametrize(
    ("url", "message"),
    [
        ("https://storage.example/%2e%2e", "safe artifact file"),
        ("http://storage.example/ea.ex5", "loopback storage"),
        ("http://127.0.0.1:9000/%2e%2e", "safe artifact file"),
        ("http://127.0.0.1:9000/", "safe artifact file"),
        ("ftp://127.0.0.1/ea.ex5", "http or https"),
        ("http:///ea.ex5", "no host"),
    ],
)
def test_refuses_unsafe_urls_before_connecting(url: str, message: str, tmp_path: Path) -> None:
    assert message in _error(lambda: download_artifact(url, str(tmp_path)))
    assert os.listdir(tmp_path) == []


def test_refuses_a_url_that_carries_credentials(tmp_path: Path) -> None:
    # Assembled here so the fixture itself is not a credentialed URL.
    url = "http://{}{}127.0.0.1/ea.ex5".format("user:synthetic", "@")

    assert "carry credentials" in _error(lambda: download_artifact(url, str(tmp_path)))
    assert os.listdir(tmp_path) == []
