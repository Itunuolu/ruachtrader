from __future__ import annotations

import http.client
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import PurePosixPath
from typing import IO

#: Comfortably above the largest artifact the API accepts (50 MiB), so the
#: limit bounds disk use on the host without rejecting a valid artifact.
DEFAULT_MAX_BYTES = 64 * 1024 * 1024
DEFAULT_TIMEOUT_SECONDS = 30.0
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
_SAFE_FILENAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$")
_CHUNK_BYTES = 65_536


class ArtifactDownloadError(RuntimeError):
    """Raised when an artifact could not be fetched within the download limits.

    Messages never contain the URL: a presigned download URL is a bearer
    credential until it expires, and the message is reported to the API.
    """


class _RefuseRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: IO[bytes],
        code: int,
        msg: str,
        headers: http.client.HTTPMessage,
        newurl: str,
    ) -> urllib.request.Request:
        raise urllib.error.HTTPError(req.full_url, code, "redirect refused", headers, fp)


def _validated_parts(url: str) -> urllib.parse.SplitResult:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("https", "http"):
        raise ArtifactDownloadError("Download URL must use http or https")
    if parts.username is not None or parts.password is not None:
        raise ArtifactDownloadError("Download URL must not carry credentials")
    if not parts.hostname:
        raise ArtifactDownloadError("Download URL has no host")
    if parts.scheme == "http" and parts.hostname not in _LOOPBACK_HOSTS:
        raise ArtifactDownloadError(
            "Downloads over plain http are allowed only from loopback storage"
        )
    return parts


def download_artifact(
    url: str,
    dest_dir: str,
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    clock: Callable[[], float] = time.monotonic,
) -> str:
    """Fetches one artifact into ``dest_dir`` and returns the local path.

    The URL comes from the API, but it is followed over a network: the
    request must stay on the host it was issued for, finish within
    ``timeout_seconds`` in total, and stay under ``max_bytes``. A partial
    file is removed, and an earlier file of the same name is only replaced
    once the whole artifact has arrived.
    """
    parts = _validated_parts(url)
    name = PurePosixPath(parts.path).name
    if not _SAFE_FILENAME.fullmatch(name):
        raise ArtifactDownloadError("Download URL does not name a safe artifact file")

    os.makedirs(dest_dir, exist_ok=True)
    destination = os.path.join(dest_dir, name)
    partial = f"{destination}.part"
    deadline = clock() + timeout_seconds
    received = 0
    try:
        opener = urllib.request.build_opener(_RefuseRedirect())
        with opener.open(url, timeout=timeout_seconds) as response, open(partial, "wb") as target:
            declared = response.headers.get("Content-Length")
            if declared is not None and declared.isdigit() and int(declared) > max_bytes:
                raise ArtifactDownloadError("Artifact exceeds the download size limit")
            while chunk := response.read(_CHUNK_BYTES):
                received += len(chunk)
                if received > max_bytes:
                    raise ArtifactDownloadError("Artifact exceeds the download size limit")
                if clock() > deadline:
                    raise ArtifactDownloadError("Artifact download exceeded its time limit")
                target.write(chunk)
        os.replace(partial, destination)
    except ArtifactDownloadError:
        _discard(partial)
        raise
    except urllib.error.HTTPError as exc:
        _discard(partial)
        raise ArtifactDownloadError(
            f"Artifact download failed with HTTP status {exc.code}"
        ) from exc
    except (OSError, http.client.HTTPException, ValueError) as exc:
        _discard(partial)
        raise ArtifactDownloadError(f"Artifact download failed ({type(exc).__name__})") from exc
    return destination


def _discard(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        return
