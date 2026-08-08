import { createHash } from 'node:crypto';

export const CONTRACT_SCHEMA_VERSION = 'foundation-v1' as const;
export const RT_COMMAND_SCHEMA_VERSION = 'RT-CMD-1' as const;
export const RT_COMMAND_SIGNATURE_ALGORITHM = 'HMAC-SHA256-RT-CMD-1' as const;
export const RT_COMMAND_AUTHENTICATION_DOMAIN = 'RT-CMD-1\u0000' as const;
export const RT_COMMAND_SIGNING_KEY_ID = 'local-hmac-v1' as const;
export const RT_TELEMETRY_SCHEMA_VERSION = 'RT-TELEMETRY-1' as const;
export const RT_TELEMETRY_SIGNATURE_ALGORITHM = 'HMAC-SHA256-RT-TELEMETRY-1' as const;
export const RT_TELEMETRY_AUTHENTICATION_DOMAIN = 'RT-TELEMETRY-1\u0000' as const;
export const RT_TELEMETRY_SIGNING_KEY_ID = 'local-telemetry-hmac-v1' as const;
export const RT_SAFETY_LEASE_SCHEMA_VERSION = 'RT-SAFETY-LEASE-1' as const;
export const RT_SAFETY_LEASE_SIGNATURE_ALGORITHM = 'HMAC-SHA256-RT-SAFETY-LEASE-1' as const;
export const RT_SAFETY_LEASE_AUTHENTICATION_DOMAIN = 'RT-SAFETY-LEASE-1\u0000' as const;
export const RT_SAFETY_LEASE_SIGNING_KEY_ID = 'local-safety-lease-hmac-v1' as const;
export const RT_SAFETY_EVIDENCE_SCHEMA_VERSION = 'RT-SAFETY-EVIDENCE-1' as const;
export const RT_SAFETY_EVIDENCE_SIGNATURE_ALGORITHM = 'HMAC-SHA256-RT-SAFETY-EVIDENCE-1' as const;
export const RT_SAFETY_EVIDENCE_AUTHENTICATION_DOMAIN = 'RT-SAFETY-EVIDENCE-1\u0000' as const;
export const RT_SAFETY_EVIDENCE_SIGNING_KEY_ID = 'local-safety-evidence-hmac-v1' as const;
export const RT_SAFETY_RECONCILIATION_SCHEMA_VERSION = 'RT-SAFETY-RECONCILIATION-1' as const;
export const RT_SAFETY_RECONCILIATION_SIGNATURE_ALGORITHM =
  'HMAC-SHA256-RT-SAFETY-RECONCILIATION-1' as const;
export const RT_SAFETY_RECONCILIATION_AUTHENTICATION_DOMAIN =
  'RT-SAFETY-RECONCILIATION-1\u0000' as const;
export const RT_SAFETY_RECONCILIATION_SIGNING_KEY_ID =
  'local-safety-reconciliation-hmac-v1' as const;
export const RT_DEMO_ATTESTATION_SCHEMA_VERSION = 'RT-DEMO-ATTESTATION-1' as const;
export const RT_DEMO_ATTESTATION_SIGNATURE_ALGORITHM = 'HMAC-SHA256-RT-DEMO-ATTESTATION-1' as const;
export const RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN =
  'RT-DEMO-ATTESTATION-1:ASSIGNED_TERMINAL\u0000' as const;
export const RT_DEMO_INDEPENDENT_ATTESTATION_AUTHENTICATION_DOMAIN =
  'RT-DEMO-ATTESTATION-1:INDEPENDENT_VERIFIER\u0000' as const;
export const RT_DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY_ID = 'local-demo-terminal-hmac-v1' as const;
export const RT_DEMO_INDEPENDENT_ATTESTATION_SIGNING_KEY_ID =
  'local-demo-verifier-hmac-v1' as const;

const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_CANONICAL_DEPTH = 32;
const PAYLOAD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export interface RtCommandSignatureInput {
  readonly commandId: string;
  readonly commandType: string;
  readonly deploymentId: string;
  readonly terminalId: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly payloadDigest: string;
  readonly manifestDigest: string | null;
  readonly controlPlaneEpoch: number;
  readonly safetyEpoch: number;
  readonly nonce: string;
  readonly idempotencyKey: string | null;
  readonly signingKeyId: string;
}

function assertUnicodeScalarString(value: string, field: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        throw new Error(`${field} contains an invalid Unicode surrogate`);
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error(`${field} contains an invalid Unicode surrogate`);
    }
  }
}

function canonicalizeValue(
  value: unknown,
  path: string,
  depth: number,
  ancestors: WeakSet<object>,
): string {
  if (depth > MAX_CANONICAL_DEPTH) {
    throw new Error('RT command JSON exceeds the maximum depth');
  }
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') {
    assertUnicodeScalarString(value, path);
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`${path} must be a safe integer`);
    }
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value !== 'object') {
    throw new Error(`${path} contains an unsupported JSON value`);
  }
  if (ancestors.has(value)) {
    throw new Error('RT command JSON cannot contain a cycle');
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value
        .map((entry, index) =>
          canonicalizeValue(entry, `${path}[${String(index)}]`, depth + 1, ancestors),
        )
        .join(',')}]`;
    }

    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    for (const key of keys) {
      if (!PAYLOAD_KEY.test(key)) {
        throw new Error(`${path} contains an invalid object key`);
      }
    }
    return `{${keys
      .map((key) => {
        const encodedKey = JSON.stringify(key);
        const encodedValue = canonicalizeValue(record[key], `${path}.${key}`, depth + 1, ancestors);
        return `${encodedKey}:${encodedValue}`;
      })
      .join(',')}}`;
  } finally {
    ancestors.delete(value);
  }
}

export function canonicalizeRtCommandJson(value: unknown): string {
  return canonicalizeValue(value, 'payload', 0, new WeakSet<object>());
}

export const canonicalizeRtTelemetryJson = canonicalizeRtCommandJson;

export function computeRtCommandPayloadDigest(payload: unknown): string {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('RT command payload must be an object');
  }
  const canonical = canonicalizeRtCommandJson(payload);
  if (Buffer.byteLength(canonical, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new Error('RT command payload exceeds the size limit');
  }
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function computeRtTelemetryPayloadDigest(payload: unknown): string {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('RT telemetry payload must be an object');
  }
  const canonical = canonicalizeRtTelemetryJson(payload);
  if (Buffer.byteLength(canonical, 'utf8') > 1024 * 1024) {
    throw new Error('RT telemetry payload exceeds the size limit');
  }
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function computeRtSafetyPayloadDigest(payload: unknown): string {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('RT safety payload must be an object');
  }
  const canonical = canonicalizeRtTelemetryJson(payload);
  if (Buffer.byteLength(canonical, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new Error('RT safety payload exceeds the size limit');
  }
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export const computeRtDemoAttestationPayloadDigest = computeRtSafetyPayloadDigest;

export function extractRtCommandManifestDigest(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('RT command payload must be an object');
  }
  const value = (payload as Record<string, unknown>)['runtimeManifestDigest'];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !SHA256.test(value)) {
    throw new Error('RT command runtime manifest digest is invalid');
  }
  return value;
}

export function buildRtCommandSignaturePayload(input: RtCommandSignatureInput): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT command payload digest is invalid');
  }
  if (input.manifestDigest !== null && !SHA256.test(input.manifestDigest)) {
    throw new Error('RT command manifest digest is invalid');
  }
  return canonicalizeRtCommandJson({
    command_id: input.commandId,
    command_type: input.commandType,
    control_plane_epoch: input.controlPlaneEpoch,
    deployment_id: input.deploymentId,
    expires_at_ms: input.expiresAtMs,
    idempotency_key: input.idempotencyKey,
    issued_at_ms: input.issuedAtMs,
    manifest_digest: input.manifestDigest,
    nonce: input.nonce,
    payload_digest: input.payloadDigest,
    safety_epoch: input.safetyEpoch,
    schema_version: RT_COMMAND_SCHEMA_VERSION,
    signature_algorithm: RT_COMMAND_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    terminal_id: input.terminalId,
  });
}

export interface RtTelemetrySignatureInput {
  readonly terminalId: string;
  readonly deploymentId: string;
  readonly sequence: number;
  readonly capturedAt: string;
  readonly payloadDigest: string;
  readonly signingKeyId: string;
}

export function buildRtTelemetrySignaturePayload(input: RtTelemetrySignatureInput): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT telemetry payload digest is invalid');
  }
  return canonicalizeRtTelemetryJson({
    captured_at: input.capturedAt,
    deployment_id: input.deploymentId,
    payload_digest: input.payloadDigest,
    schema_version: RT_TELEMETRY_SCHEMA_VERSION,
    sequence: input.sequence,
    signature_algorithm: RT_TELEMETRY_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    terminal_id: input.terminalId,
  });
}

export interface RtSafetyLeaseSignatureInput {
  readonly hostId: string;
  readonly terminalInstanceId: string;
  readonly deploymentId: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly payloadDigest: string;
  readonly signingKeyId: string;
}

export function buildRtSafetyLeaseSignaturePayload(input: RtSafetyLeaseSignatureInput): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT safety lease payload digest is invalid');
  }
  return canonicalizeRtTelemetryJson({
    deployment_id: input.deploymentId,
    expires_at: input.expiresAt,
    host_id: input.hostId,
    issued_at: input.issuedAt,
    payload_digest: input.payloadDigest,
    schema_version: RT_SAFETY_LEASE_SCHEMA_VERSION,
    signature_algorithm: RT_SAFETY_LEASE_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    terminal_instance_id: input.terminalInstanceId,
  });
}

export interface RtSafetyEvidenceSignatureInput {
  readonly hostId: string;
  readonly terminalInstanceId: string;
  readonly deploymentId: string;
  readonly evidenceSequence: number;
  readonly observedAt: string;
  readonly payloadDigest: string;
  readonly signingKeyId: string;
}

export function buildRtSafetyEvidenceSignaturePayload(
  input: RtSafetyEvidenceSignatureInput,
): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT safety evidence payload digest is invalid');
  }
  return canonicalizeRtTelemetryJson({
    deployment_id: input.deploymentId,
    evidence_sequence: input.evidenceSequence,
    host_id: input.hostId,
    observed_at: input.observedAt,
    payload_digest: input.payloadDigest,
    schema_version: RT_SAFETY_EVIDENCE_SCHEMA_VERSION,
    signature_algorithm: RT_SAFETY_EVIDENCE_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    terminal_instance_id: input.terminalInstanceId,
  });
}

export interface RtSafetyReconciliationSignatureInput {
  readonly reconciliationId: string;
  readonly hostId: string;
  readonly terminalInstanceId: string;
  readonly deploymentId: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly payloadDigest: string;
  readonly signingKeyId: string;
}

export function buildRtSafetyReconciliationSignaturePayload(
  input: RtSafetyReconciliationSignatureInput,
): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT safety reconciliation payload digest is invalid');
  }
  return canonicalizeRtTelemetryJson({
    deployment_id: input.deploymentId,
    expires_at: input.expiresAt,
    host_id: input.hostId,
    issued_at: input.issuedAt,
    payload_digest: input.payloadDigest,
    reconciliation_id: input.reconciliationId,
    schema_version: RT_SAFETY_RECONCILIATION_SCHEMA_VERSION,
    signature_algorithm: RT_SAFETY_RECONCILIATION_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    terminal_instance_id: input.terminalInstanceId,
  });
}

export type RtDemoAttestationSource = 'ASSIGNED_TERMINAL' | 'INDEPENDENT_VERIFIER';

export interface RtDemoAttestationSignatureInput {
  readonly challengeId: string;
  readonly sourceType: RtDemoAttestationSource;
  readonly sourceId: string;
  readonly sourceHostId: string;
  readonly accountId: string;
  readonly deploymentId: string;
  readonly terminalInstanceId: string;
  readonly observedAt: string;
  readonly payloadDigest: string;
  readonly signingKeyId: string;
}

export function buildRtDemoAttestationSignaturePayload(
  input: RtDemoAttestationSignatureInput,
): string {
  if (!SHA256.test(input.payloadDigest)) {
    throw new Error('RT demo attestation payload digest is invalid');
  }
  return canonicalizeRtTelemetryJson({
    account_id: input.accountId,
    challenge_id: input.challengeId,
    deployment_id: input.deploymentId,
    observed_at: input.observedAt,
    payload_digest: input.payloadDigest,
    schema_version: RT_DEMO_ATTESTATION_SCHEMA_VERSION,
    signature_algorithm: RT_DEMO_ATTESTATION_SIGNATURE_ALGORITHM,
    signing_key_id: input.signingKeyId,
    source_host_id: input.sourceHostId,
    source_id: input.sourceId,
    source_type: input.sourceType,
    terminal_instance_id: input.terminalInstanceId,
  });
}

export type HealthStatus = 'live' | 'ready' | 'not_ready';

export interface HealthResponse {
  readonly status: HealthStatus;
}

export interface ServiceIdentity {
  readonly name: string;
  readonly kind: 'api' | 'worker' | 'notification-worker';
}
