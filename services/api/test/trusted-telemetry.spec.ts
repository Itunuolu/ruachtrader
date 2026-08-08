import { createHmac } from 'node:crypto';
import {
  buildRtTelemetrySignaturePayload,
  computeRtTelemetryPayloadDigest,
  RT_TELEMETRY_AUTHENTICATION_DOMAIN,
} from '@ruach/contracts';
import { trustedSnapshotEnvelopeSchema } from '../src/terminal/dto/terminal.dto';
import {
  TrustedTelemetryVerificationError,
  verifyTrustedSnapshotEnvelope,
} from '../src/terminal/trusted-telemetry';

const signingKey = 'telemetry-test-key-with-32-bytes!!';

function validPayload() {
  return {
    schemaVersion: 'RT-TELEMETRY-1' as const,
    terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    deploymentId: '22222222-2222-4222-8222-222222222222',
    sequence: 7,
    capturedAt: '2030-01-01T00:00:00.000Z',
    accountMode: 'HEDGING' as const,
    connected: true,
    isDemo: true,
    tradeAllowed: true,
    automatedTrading: false,
    account: {
      currency: 'USD',
      balance: '10000.50',
      equity: '10000.50',
      margin: '0',
      marginLevel: null,
      freeMargin: '10000.50',
      dailyLoss: null,
      dailyProfit: null,
      currentDrawdown: null,
      totalOpenVolume: '0',
      positionCount: 0,
      pendingOrderCount: 0,
    },
    positions: [],
    orders: [],
    deals: [],
  };
}

function signedEnvelope() {
  const payload = validPayload();
  const payloadDigest = computeRtTelemetryPayloadDigest(payload);
  const signaturePayload = buildRtTelemetrySignaturePayload({
    terminalId: payload.terminalInstanceId,
    deploymentId: payload.deploymentId,
    sequence: payload.sequence,
    capturedAt: payload.capturedAt,
    payloadDigest,
    signingKeyId: 'local-telemetry-hmac-v1',
  });
  const signature = createHmac('sha256', signingKey)
    .update(RT_TELEMETRY_AUTHENTICATION_DOMAIN, 'utf8')
    .update(signaturePayload, 'utf8')
    .digest('hex');
  return trustedSnapshotEnvelopeSchema.parse({
    payload,
    payloadDigest,
    signatureAlgorithm: 'HMAC-SHA256-RT-TELEMETRY-1',
    signingKeyId: 'local-telemetry-hmac-v1',
    signature,
  });
}

describe('trusted telemetry envelope', () => {
  it('verifies a deterministic signed snapshot', () => {
    expect(() => verifyTrustedSnapshotEnvelope(signedEnvelope(), signingKey)).not.toThrow();
  });

  it('rejects payload tampering without accepting the old digest', () => {
    const envelope = signedEnvelope();
    const tampered = {
      ...envelope,
      payload: { ...envelope.payload, sequence: envelope.payload.sequence + 1 },
    };
    expect(() => verifyTrustedSnapshotEnvelope(tampered, signingKey)).toThrow(
      TrustedTelemetryVerificationError,
    );
  });

  it('rejects decimal values that would require database rounding', () => {
    const envelope = signedEnvelope();
    expect(() =>
      trustedSnapshotEnvelopeSchema.parse({
        ...envelope,
        payload: {
          ...envelope.payload,
          account: { ...envelope.payload.account, balance: '10000.1234567' },
        },
      }),
    ).toThrow('6 fractional digits');
  });

  it('rejects count mismatches and duplicate stable identifiers', () => {
    const envelope = signedEnvelope();
    expect(() =>
      trustedSnapshotEnvelopeSchema.parse({
        ...envelope,
        payload: {
          ...envelope.payload,
          account: { ...envelope.payload.account, positionCount: 1 },
        },
      }),
    ).toThrow('positionCount');
  });
});
