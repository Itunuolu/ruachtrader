from __future__ import annotations

from collections.abc import Callable, Mapping
from datetime import UTC, datetime

from .admission import HostControlAdmissionService
from .contract import HostControlOperation
from .journal import AdmissionStatus, HostControlJournal
from .manifest import RuntimeManifest, RuntimeManifestError
from .response import (
    HostControlResponse,
    HostControlResponseAuthenticator,
    HostControlResponseStatus,
    HostRuntimeState,
)
from .safety import (
    IndependentSafetyGuard,
    SafetyContractError,
    SafetyEvidenceEnvelope,
    SafetyGuardError,
)
from .windows_policy import ApplicationControlPreflight


class HostControlRequestProcessor:
    """Produces signed, durable, fail-closed results without performing runtime effects."""

    def __init__(
        self,
        admission: HostControlAdmissionService,
        journal: HostControlJournal,
        response_authenticator: HostControlResponseAuthenticator,
        application_control: Callable[[], ApplicationControlPreflight],
        runtime_manifest: Callable[[str, str], RuntimeManifest],
        publish_runtime_manifest: Callable[[RuntimeManifest], str] | None = None,
        safety_guard: IndependentSafetyGuard | None = None,
    ) -> None:
        self._admission = admission
        self._journal = journal
        self._response_authenticator = response_authenticator
        self._application_control = application_control
        self._runtime_manifest = runtime_manifest
        self._publish_runtime_manifest = publish_runtime_manifest
        self._safety_guard = safety_guard

    def process(
        self,
        raw: Mapping[str, object],
        *,
        now: datetime | None = None,
    ) -> HostControlResponse:
        observed_at = (now or datetime.now(UTC)).astimezone(UTC)
        admitted = self._admission.admit(raw, now=observed_at)
        request = admitted.request
        if admitted.admission.status is AdmissionStatus.DUPLICATE:
            stored = self._journal.load_result(request.request_id)
            if stored is not None:
                return self._response_authenticator.sign(stored)
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.OUTCOME_UNKNOWN,
                reason_code="RESULT_RECONCILIATION_REQUIRED",
                runtime_state=HostRuntimeState.UNKNOWN,
                application_control_eligible=False,
                server_time=observed_at,
            )
            self._journal.record_result(response)
            return self._response_authenticator.sign(response)

        if request.operation is HostControlOperation.PUBLISH_RUNTIME_MANIFEST:
            runtime_manifest = request.runtime_manifest
            try:
                if runtime_manifest is None or self._publish_runtime_manifest is None:
                    raise RuntimeManifestError("Runtime manifest publication is unavailable")
                published_digest = self._publish_runtime_manifest(runtime_manifest)
                if published_digest != request.manifest_digest:
                    raise RuntimeManifestError("Runtime manifest digest does not match")
            except RuntimeManifestError:
                response = self._new_response(
                    request_id=request.request_id,
                    deployment_id=request.deployment_id,
                    sequence=request.sequence,
                    safety_epoch=request.safety_epoch,
                    status=HostControlResponseStatus.REJECTED,
                    reason_code="RUNTIME_MANIFEST_INVALID",
                    runtime_state=HostRuntimeState.STOPPED,
                    application_control_eligible=False,
                    server_time=observed_at,
                )
                self._journal.record_result(response)
                return self._response_authenticator.sign(response)

            try:
                preflight = self._application_control()
                eligible = preflight.enforced
            except Exception:
                eligible = False
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.COMPLETED,
                reason_code="RUNTIME_MANIFEST_PUBLISHED",
                runtime_state=HostRuntimeState.STOPPED,
                application_control_eligible=eligible,
                server_time=observed_at,
            )
            self._journal.record_result(response)
            return self._response_authenticator.sign(response)

        try:
            self._runtime_manifest(request.deployment_id, request.manifest_digest)
        except RuntimeManifestError:
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=(
                    HostControlResponseStatus.OUTCOME_UNKNOWN
                    if request.operation is HostControlOperation.STOP_TERMINAL
                    else HostControlResponseStatus.REJECTED
                ),
                reason_code="RUNTIME_MANIFEST_INVALID",
                runtime_state=(
                    HostRuntimeState.UNKNOWN
                    if request.operation is HostControlOperation.STOP_TERMINAL
                    else HostRuntimeState.BLOCKED
                ),
                application_control_eligible=False,
                server_time=observed_at,
            )
            self._journal.record_result(response)
            return self._response_authenticator.sign(response)

        try:
            preflight = self._application_control()
            eligible = preflight.enforced
        except Exception:
            eligible = False

        if request.operation is HostControlOperation.REFRESH_SAFETY_LEASE:
            evidence: SafetyEvidenceEnvelope | None = None
            try:
                if request.safety_lease is None or self._safety_guard is None:
                    raise SafetyGuardError("Independent safety guard is unavailable")
                evidence = self._safety_guard.refresh(
                    request.safety_lease,
                    application_control_eligible=eligible,
                    now=observed_at,
                )
                response = self._new_response(
                    request_id=request.request_id,
                    deployment_id=request.deployment_id,
                    sequence=request.sequence,
                    safety_epoch=request.safety_epoch,
                    status=HostControlResponseStatus.COMPLETED,
                    reason_code=evidence.payload.reason_code,
                    runtime_state=HostRuntimeState(evidence.payload.runtime_state.value),
                    application_control_eligible=eligible,
                    server_time=observed_at,
                    safety_evidence=evidence,
                )
            except (SafetyContractError, SafetyGuardError, RuntimeManifestError):
                response = self._new_response(
                    request_id=request.request_id,
                    deployment_id=request.deployment_id,
                    sequence=request.sequence,
                    safety_epoch=request.safety_epoch,
                    status=HostControlResponseStatus.REJECTED,
                    reason_code="SAFETY_LEASE_REJECTED",
                    runtime_state=HostRuntimeState.BLOCKED,
                    application_control_eligible=eligible,
                    server_time=observed_at,
                )
            self._journal.record_result(response)
            return self._response_authenticator.sign(response)

        if request.operation is HostControlOperation.RECONCILE_SAFETY_LATCH:
            evidence = None
            try:
                if (
                    request.safety_reconciliation_authorization is None
                    or self._safety_guard is None
                ):
                    raise SafetyGuardError("Independent safety guard is unavailable")
                evidence = self._safety_guard.reconcile(
                    request.safety_reconciliation_authorization,
                    application_control_eligible=eligible,
                    now=observed_at,
                )
                response = self._new_response(
                    request_id=request.request_id,
                    deployment_id=request.deployment_id,
                    sequence=request.sequence,
                    safety_epoch=request.safety_epoch,
                    status=HostControlResponseStatus.COMPLETED,
                    reason_code=evidence.payload.reason_code,
                    runtime_state=HostRuntimeState(evidence.payload.runtime_state.value),
                    application_control_eligible=eligible,
                    server_time=observed_at,
                    safety_evidence=evidence,
                )
            except (SafetyContractError, SafetyGuardError, RuntimeManifestError):
                response = self._new_response(
                    request_id=request.request_id,
                    deployment_id=request.deployment_id,
                    sequence=request.sequence,
                    safety_epoch=request.safety_epoch,
                    status=HostControlResponseStatus.REJECTED,
                    reason_code="SAFETY_RECONCILIATION_REJECTED",
                    runtime_state=HostRuntimeState.BLOCKED,
                    application_control_eligible=eligible,
                    server_time=observed_at,
                )
            self._journal.record_result(response)
            return self._response_authenticator.sign(response)

        if request.operation is HostControlOperation.QUERY_STATUS:
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.COMPLETED,
                reason_code="HOST_CONTROL_RUNTIME_BLOCKED",
                runtime_state=HostRuntimeState.BLOCKED,
                application_control_eligible=eligible,
                server_time=observed_at,
            )
        elif request.operation is HostControlOperation.START_TERMINAL:
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.REJECTED,
                reason_code="TRADING_ACTIVATION_GATE_CLOSED",
                runtime_state=HostRuntimeState.BLOCKED,
                application_control_eligible=eligible,
                server_time=observed_at,
            )
        else:
            response = self._new_response(
                request_id=request.request_id,
                deployment_id=request.deployment_id,
                sequence=request.sequence,
                safety_epoch=request.safety_epoch,
                status=HostControlResponseStatus.OUTCOME_UNKNOWN,
                reason_code="RUNTIME_STATE_UNCONFIRMED",
                runtime_state=HostRuntimeState.UNKNOWN,
                application_control_eligible=eligible,
                server_time=observed_at,
            )
        self._journal.record_result(response)
        return self._response_authenticator.sign(response)

    @staticmethod
    def _new_response(
        *,
        request_id: str,
        deployment_id: str,
        sequence: int,
        safety_epoch: int,
        status: HostControlResponseStatus,
        reason_code: str,
        runtime_state: HostRuntimeState,
        application_control_eligible: bool,
        server_time: datetime,
        safety_evidence: SafetyEvidenceEnvelope | None = None,
    ) -> HostControlResponse:
        return HostControlResponse(
            request_id=request_id,
            deployment_id=deployment_id,
            sequence=sequence,
            safety_epoch=safety_epoch,
            status=status,
            reason_code=reason_code,
            runtime_state=runtime_state,
            application_control_eligible=application_control_eligible,
            server_time=server_time,
            safety_evidence=safety_evidence,
            authentication_tag="0" * 64,
        )
