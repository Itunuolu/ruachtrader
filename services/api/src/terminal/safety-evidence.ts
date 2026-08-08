import {
  buildRtSafetyEvidenceSignaturePayload,
  buildRtSafetyLeaseSignaturePayload,
  buildRtSafetyReconciliationSignaturePayload,
  computeRtSafetyPayloadDigest,
  RT_SAFETY_EVIDENCE_AUTHENTICATION_DOMAIN,
  RT_SAFETY_EVIDENCE_SIGNING_KEY_ID,
  RT_SAFETY_LEASE_AUTHENTICATION_DOMAIN,
  RT_SAFETY_LEASE_SCHEMA_VERSION,
  RT_SAFETY_LEASE_SIGNATURE_ALGORITHM,
  RT_SAFETY_LEASE_SIGNING_KEY_ID,
  RT_SAFETY_RECONCILIATION_AUTHENTICATION_DOMAIN,
  RT_SAFETY_RECONCILIATION_SCHEMA_VERSION,
  RT_SAFETY_RECONCILIATION_SIGNATURE_ALGORITHM,
  RT_SAFETY_RECONCILIATION_SIGNING_KEY_ID,
} from '@ruach/contracts';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  SafetyEvidenceEnvelope,
  SafetyLeaseEnvelope,
  SafetyLeasePayload,
  SafetyReconciliationEnvelope,
  SafetyReconciliationPayload,
} from './dto/terminal.dto.js';

export class SafetyEvidenceVerificationError extends Error {}

function equalHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function requireSigningKey(value: string, name: string): string {
  if (Buffer.byteLength(value, 'utf8') < 32) {
    throw new Error(`${name} must contain at least 32 UTF-8 bytes`);
  }
  return value;
}

export function issueSafetyLease(
  input: Omit<SafetyLeasePayload, 'schemaVersion' | 'issuedAt' | 'expiresAt' | 'nonce'> & {
    readonly capturedAt: string;
  },
  signingKey: string,
  now = new Date(),
): SafetyLeaseEnvelope {
  requireSigningKey(signingKey, 'SAFETY_LEASE_SIGNING_KEY');
  const capturedAt = new Date(input.capturedAt);
  const expiresAt = new Date(capturedAt.getTime() + 15_000);
  if (expiresAt.getTime() <= now.getTime()) {
    throw new SafetyEvidenceVerificationError('Trusted telemetry is too old for a safety lease');
  }
  const payload: SafetyLeasePayload = {
    schemaVersion: RT_SAFETY_LEASE_SCHEMA_VERSION,
    hostId: input.hostId,
    terminalInstanceId: input.terminalInstanceId,
    deploymentId: input.deploymentId,
    runtimeManifestDigest: input.runtimeManifestDigest,
    safetyEpoch: input.safetyEpoch,
    telemetrySequence: input.telemetrySequence,
    telemetryDigest: input.telemetryDigest,
    capturedAt: capturedAt.toISOString(),
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    automatedTrading: input.automatedTrading,
    authorizedRuntimeState: input.authorizedRuntimeState,
    nonce: randomBytes(24).toString('base64url'),
  };
  const payloadDigest = computeRtSafetyPayloadDigest(payload);
  const signaturePayload = buildRtSafetyLeaseSignaturePayload({
    hostId: payload.hostId,
    terminalInstanceId: payload.terminalInstanceId,
    deploymentId: payload.deploymentId,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    payloadDigest,
    signingKeyId: RT_SAFETY_LEASE_SIGNING_KEY_ID,
  });
  return {
    payload,
    payloadDigest,
    signatureAlgorithm: RT_SAFETY_LEASE_SIGNATURE_ALGORITHM,
    signingKeyId: RT_SAFETY_LEASE_SIGNING_KEY_ID,
    signature: createHmac('sha256', signingKey)
      .update(RT_SAFETY_LEASE_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex'),
  };
}

export function verifySafetyEvidenceEnvelope(
  envelope: SafetyEvidenceEnvelope,
  signingKey: string,
): void {
  requireSigningKey(signingKey, 'SAFETY_EVIDENCE_SIGNING_KEY');
  if (envelope.signingKeyId !== RT_SAFETY_EVIDENCE_SIGNING_KEY_ID) {
    throw new SafetyEvidenceVerificationError('Safety evidence signing key is invalid');
  }
  const computedDigest = computeRtSafetyPayloadDigest(envelope.payload);
  if (!equalHex(computedDigest, envelope.payloadDigest)) {
    throw new SafetyEvidenceVerificationError('Safety evidence payload digest mismatch');
  }
  const signaturePayload = buildRtSafetyEvidenceSignaturePayload({
    hostId: envelope.payload.hostId,
    terminalInstanceId: envelope.payload.terminalInstanceId,
    deploymentId: envelope.payload.deploymentId,
    evidenceSequence: envelope.payload.evidenceSequence,
    observedAt: envelope.payload.observedAt,
    payloadDigest: envelope.payloadDigest,
    signingKeyId: envelope.signingKeyId,
  });
  const computedSignature = createHmac('sha256', signingKey)
    .update(RT_SAFETY_EVIDENCE_AUTHENTICATION_DOMAIN, 'utf8')
    .update(signaturePayload, 'utf8')
    .digest('hex');
  if (!equalHex(computedSignature, envelope.signature)) {
    throw new SafetyEvidenceVerificationError('Safety evidence signature is invalid');
  }
}

export function issueSafetyReconciliationAuthorization(
  input: Omit<
    SafetyReconciliationPayload,
    | 'schemaVersion'
    | 'issuedAt'
    | 'expiresAt'
    | 'nonce'
    | 'connected'
    | 'isDemo'
    | 'accountMode'
    | 'automatedTradingDisabled'
    | 'pendingOrderCount'
    | 'safetyActionsConfirmed'
    | 'authorizedTargetState'
  > & {
    readonly issuedAt: Date;
    readonly expiresAt: Date;
    readonly nonce: string;
  },
  signingKey: string,
): SafetyReconciliationEnvelope {
  requireSigningKey(signingKey, 'SAFETY_RECONCILIATION_SIGNING_KEY');
  const payload: SafetyReconciliationPayload = {
    schemaVersion: RT_SAFETY_RECONCILIATION_SCHEMA_VERSION,
    reconciliationId: input.reconciliationId,
    hostId: input.hostId,
    terminalInstanceId: input.terminalInstanceId,
    deploymentId: input.deploymentId,
    runtimeManifestDigest: input.runtimeManifestDigest,
    safetyEpoch: input.safetyEpoch,
    telemetrySequence: input.telemetrySequence,
    telemetryDigest: input.telemetryDigest,
    issuedAt: input.issuedAt.toISOString(),
    expiresAt: input.expiresAt.toISOString(),
    nonce: input.nonce,
    connected: true,
    isDemo: true,
    accountMode: 'HEDGING',
    automatedTradingDisabled: true,
    pendingOrderCount: 0,
    safetyActionsConfirmed: true,
    authorizedTargetState: 'STOPPED',
  };
  const payloadDigest = computeRtSafetyPayloadDigest(payload);
  const signaturePayload = buildRtSafetyReconciliationSignaturePayload({
    reconciliationId: payload.reconciliationId,
    hostId: payload.hostId,
    terminalInstanceId: payload.terminalInstanceId,
    deploymentId: payload.deploymentId,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    payloadDigest,
    signingKeyId: RT_SAFETY_RECONCILIATION_SIGNING_KEY_ID,
  });
  return {
    payload,
    payloadDigest,
    signatureAlgorithm: RT_SAFETY_RECONCILIATION_SIGNATURE_ALGORITHM,
    signingKeyId: RT_SAFETY_RECONCILIATION_SIGNING_KEY_ID,
    signature: createHmac('sha256', signingKey)
      .update(RT_SAFETY_RECONCILIATION_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex'),
  };
}
