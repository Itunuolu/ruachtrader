import {
  buildRtTelemetrySignaturePayload,
  computeRtTelemetryPayloadDigest,
  RT_TELEMETRY_AUTHENTICATION_DOMAIN,
} from '@ruach/contracts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TrustedSnapshotEnvelope } from './dto/terminal.dto.js';

export class TrustedTelemetryVerificationError extends Error {}

function equalHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

export function verifyTrustedSnapshotEnvelope(
  envelope: TrustedSnapshotEnvelope,
  signingKey: string,
): void {
  if (Buffer.byteLength(signingKey, 'utf8') < 32) {
    throw new Error('TELEMETRY_SIGNING_KEY must contain at least 32 UTF-8 bytes');
  }

  const computedDigest = computeRtTelemetryPayloadDigest(envelope.payload);
  if (!equalHex(computedDigest, envelope.payloadDigest)) {
    throw new TrustedTelemetryVerificationError('Telemetry payload digest mismatch');
  }

  const signaturePayload = buildRtTelemetrySignaturePayload({
    terminalId: envelope.payload.terminalInstanceId,
    deploymentId: envelope.payload.deploymentId,
    sequence: envelope.payload.sequence,
    capturedAt: envelope.payload.capturedAt,
    payloadDigest: envelope.payloadDigest,
    signingKeyId: envelope.signingKeyId,
  });
  const computedSignature = createHmac('sha256', signingKey)
    .update(RT_TELEMETRY_AUTHENTICATION_DOMAIN, 'utf8')
    .update(signaturePayload, 'utf8')
    .digest('hex');

  if (!equalHex(computedSignature, envelope.signature)) {
    throw new TrustedTelemetryVerificationError('Telemetry signature is invalid');
  }
}
