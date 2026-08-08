from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from ruach_agent_common import StructuredLogger

from .telemetry import sign_telemetry_payload


@dataclass(frozen=True, slots=True)
class CommandPollResult:
    command: dict[str, Any] | None
    correlation_id: str | None


@dataclass(frozen=True, slots=True)
class ClaimResult:
    claimed: bool
    command: dict[str, Any] | None


class ApiClient:
    def __init__(
        self,
        base_url: str,
        machine_token: str,
        agent_id: str | None = None,
        timeout_seconds: float = 30,
    ) -> None:
        self._base = base_url.rstrip("/")
        self._token = machine_token
        self._agent_id = agent_id
        self._timeout = timeout_seconds

    def register_host(self, hostname: str, agent_version: str) -> dict[str, Any]:
        body = json.dumps(
            {
                "hostname": hostname,
                "agentVersion": agent_version,
                "agentId": self._agent_id,
            }
        ).encode("utf-8")
        result = self._request("POST", "/v1/terminal/hosts", body)
        return result if result is not None else {}

    def poll_commands(
        self,
        terminal_id: str,
        deployment_id: str | None = None,
    ) -> CommandPollResult:
        params = [f"instanceId={terminal_id}"]
        if deployment_id:
            params.append(f"deploymentId={deployment_id}")
        query = "&".join(params)
        result = self._request("GET", f"/v1/terminal/hosts/{terminal_id}/commands?{query}")
        if result is None:
            return CommandPollResult(command=None, correlation_id=None)
        commands = result.get("commands", [])
        raw = commands[0] if commands else None
        return CommandPollResult(
            command=raw,
            correlation_id=None,
        )

    def claim_command(self, host_id: str, instance_id: str) -> ClaimResult:
        body = json.dumps(
            {
                "hostId": host_id,
                "instanceId": instance_id,
            }
        ).encode("utf-8")
        result = self._request("POST", "/v1/terminal/commands/claims", body)
        if result is None:
            return ClaimResult(claimed=False, command=None)
        claimed = result.get("claimed", False)
        command = result.get("command") if claimed else None
        return ClaimResult(claimed=bool(claimed), command=command)

    def report_result(
        self,
        command_id: str,
        status: str,
        output: Mapping[str, object] | None = None,
        error_message: str | None = None,
    ) -> None:
        body: dict[str, object] = {"status": status}
        if output is not None:
            body["output"] = output
        if error_message is not None:
            body["errorMessage"] = error_message
        self._request(
            "POST",
            f"/v1/terminal/commands/{command_id}/result",
            json.dumps(body).encode("utf-8"),
        )

    def send_heartbeat(
        self,
        terminal_id: str,
        status: str,
        payload: Mapping[str, object] | None = None,
    ) -> None:
        body: dict[str, object] = {
            "instanceId": terminal_id,
            "status": status,
        }
        if payload is not None:
            for k, v in payload.items():
                body[k] = v
        self._request(
            "PATCH",
            f"/v1/terminal/hosts/{terminal_id}/heartbeat",
            json.dumps(body).encode("utf-8"),
        )

    def send_snapshot(
        self,
        payload: Mapping[str, object],
        telemetry_signing_key: str,
    ) -> dict[str, Any]:
        body = sign_telemetry_payload(payload, telemetry_signing_key)
        result = self._request(
            "POST",
            "/v1/terminal/telemetry/snapshots",
            json.dumps(body).encode("utf-8"),
        )
        return result if result is not None else {}

    def send_safety_evidence(self, envelope: Mapping[str, object]) -> dict[str, Any]:
        result = self._request(
            "POST",
            "/v1/terminal/safety/evidence",
            json.dumps(dict(envelope)).encode("utf-8"),
        )
        return result if result is not None else {}

    def send_demo_attestation(self, envelope: Mapping[str, object]) -> dict[str, Any]:
        result = self._request(
            "POST",
            "/v1/terminal/demo-attestations",
            json.dumps(dict(envelope)).encode("utf-8"),
        )
        return result if result is not None else {}

    def claim_independent_demo_challenge(self) -> dict[str, Any] | None:
        result = self._request("POST", "/v1/demo-verifier/claims", b"{}")
        if result is None:
            return None
        challenge = result.get("challenge")
        return challenge if isinstance(challenge, dict) else None

    def send_independent_demo_attestation(
        self,
        envelope: Mapping[str, object],
    ) -> dict[str, Any]:
        result = self._request(
            "POST",
            "/v1/demo-verifier/attestations",
            json.dumps(dict(envelope)).encode("utf-8"),
        )
        return result if result is not None else {}

    def get_download_url(
        self,
        storage_key: str,
        deployment_id: str,
        instance_id: str,
    ) -> str | None:
        query = urllib.parse.urlencode(
            {
                "key": storage_key,
                "deploymentId": deployment_id,
                "instanceId": instance_id,
            }
        )
        result = self._request(
            "GET",
            f"/v1/terminal/storage/download-url?{query}",
        )
        if result is None:
            return None
        return str(result.get("url")) if result.get("url") is not None else None

    def get_credential_package(
        self,
        deployment_id: str,
        instance_id: str,
    ) -> dict[str, Any] | None:
        result = self._request(
            "GET",
            (
                f"/v1/terminal/deployments/{deployment_id}/credentials"
                f"?instanceId={urllib.parse.quote(instance_id, safe='')}"
            ),
        )
        return result

    def _request(
        self,
        method: str,
        path: str,
        body: bytes | None = None,
    ) -> dict[str, Any] | None:
        url = f"{self._base}{path}"
        headers = {
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
        }
        req = urllib.request.Request(
            url,
            data=body,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                raw = resp.read()
                if not raw:
                    return None
                parsed: dict[str, Any] = json.loads(raw)
                return parsed
        except urllib.error.HTTPError as exc:
            if exc.code == 404 or exc.code == 204:
                return None
            raise RuntimeError(f"API request failed: {exc.code} {exc.reason}") from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(f"API connection failed: {exc.reason}") from exc


class HeartbeatSender:
    def __init__(
        self,
        api: ApiClient,
        terminal_id: str,
        logger: StructuredLogger,
    ) -> None:
        self._api = api
        self._terminal_id = terminal_id
        self._logger = logger

    def send(self, adapter_status: str, payload: Mapping[str, object] | None = None) -> None:
        try:
            self._api.send_heartbeat(self._terminal_id, adapter_status, payload)
            self._logger.info(
                "heartbeat_sent",
                {
                    "terminalId": self._terminal_id,
                    "status": adapter_status,
                },
            )
        except RuntimeError as exc:
            self._logger.error(
                "heartbeat_failed",
                {
                    "terminalId": self._terminal_id,
                    "error": str(exc),
                },
            )
