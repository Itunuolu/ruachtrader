import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  buildRtDemoAttestationSignaturePayload,
  computeRtDemoAttestationPayloadDigest,
  RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN,
  RT_DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY_ID,
  RT_DEMO_INDEPENDENT_ATTESTATION_AUTHENTICATION_DOMAIN,
  RT_DEMO_INDEPENDENT_ATTESTATION_SIGNING_KEY_ID,
} from '@ruach/contracts';
import type { DemoAttestationEnvelope } from './dto/demo-verification.dto.js';

export class DemoAttestationVerificationError extends Error {}

function equalHex(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function verifyDemoAttestationEnvelope(
  envelope: DemoAttestationEnvelope,
  assignedSigningKey: string,
  independentSigningKey: string,
): void {
  const assigned = envelope.payload.sourceType === 'ASSIGNED_TERMINAL';
  const signingKey = assigned ? assignedSigningKey : independentSigningKey;
  const expectedKeyId = assigned
    ? RT_DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY_ID
    : RT_DEMO_INDEPENDENT_ATTESTATION_SIGNING_KEY_ID;
  const authenticationDomain = assigned
    ? RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN
    : RT_DEMO_INDEPENDENT_ATTESTATION_AUTHENTICATION_DOMAIN;

  if (Buffer.byteLength(signingKey, 'utf8') < 32) {
    throw new DemoAttestationVerificationError('Demo attestation trust is not configured');
  }
  if (envelope.signingKeyId !== expectedKeyId) {
    throw new DemoAttestationVerificationError('Demo attestation key domain is invalid');
  }

  const computedDigest = computeRtDemoAttestationPayloadDigest(envelope.payload);
  if (!equalHex(computedDigest, envelope.payloadDigest)) {
    throw new DemoAttestationVerificationError('Demo attestation payload digest is invalid');
  }

  const signaturePayload = buildRtDemoAttestationSignaturePayload({
    challengeId: envelope.payload.challengeId,
    sourceType: envelope.payload.sourceType,
    sourceId: envelope.payload.sourceId,
    sourceHostId: envelope.payload.sourceHostId,
    accountId: envelope.payload.accountId,
    deploymentId: envelope.payload.deploymentId,
    terminalInstanceId: envelope.payload.terminalInstanceId,
    observedAt: envelope.payload.observedAt,
    payloadDigest: envelope.payloadDigest,
    signingKeyId: envelope.signingKeyId,
  });
  const computedSignature = createHmac('sha256', signingKey)
    .update(authenticationDomain, 'utf8')
    .update(signaturePayload, 'utf8')
    .digest('hex');
  if (!equalHex(computedSignature, envelope.signature)) {
    throw new DemoAttestationVerificationError('Demo attestation signature is invalid');
  }
}

export function computeAccountLoginDigest(accountNumber: string, lookupKey: string): string {
  if (Buffer.byteLength(lookupKey, 'utf8') < 32) {
    throw new DemoAttestationVerificationError(
      'ACCOUNT_ATTESTATION_LOOKUP_KEY must contain at least 32 UTF-8 bytes',
    );
  }
  return createHmac('sha256', lookupKey)
    .update('RT-DEMO-ACCOUNT-LOOKUP-1\u0000', 'utf8')
    .update(accountNumber, 'utf8')
    .digest('hex');
}
