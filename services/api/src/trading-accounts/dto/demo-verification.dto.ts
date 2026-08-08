import { z } from 'zod';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const boundedName = z.string().trim().min(1).max(128);

export const createDemoVerificationSchema = z
  .object({
    deploymentId: z.string().uuid(),
  })
  .strict();

export type CreateDemoVerificationInput = z.infer<typeof createDemoVerificationSchema>;

export const demoAttestationPayloadSchema = z
  .object({
    schemaVersion: z.literal('RT-DEMO-ATTESTATION-1'),
    challengeId: z.string().uuid(),
    challengeNonce: z.string().regex(/^[A-Za-z0-9_-]{32,86}$/),
    sourceType: z.enum(['ASSIGNED_TERMINAL', 'INDEPENDENT_VERIFIER']),
    sourceId: z.string().uuid(),
    sourceHostId: z.string().uuid(),
    accountId: z.string().uuid(),
    deploymentId: z.string().uuid(),
    terminalInstanceId: z.string().uuid(),
    serverName: boundedName,
    brokerName: boundedName,
    accountLoginDigest: sha256,
    environmentType: z.enum(['DEMO', 'REAL', 'CONTEST', 'UNKNOWN']),
    tradeMode: z.enum(['DEMO', 'REAL', 'CONTEST', 'UNKNOWN']),
    accountMode: z.enum(['HEDGING', 'NETTING', 'UNKNOWN']),
    currency: z.string().regex(/^[A-Z0-9]{3,8}$/),
    capabilityProfile: z.literal('DERIV_MT5_HEDGING_DEMO_V1'),
    connected: z.boolean(),
    telemetrySequence: z.number().int().safe().positive(),
    telemetryDigest: sha256,
    observedAt: z.string().datetime(),
    validUntil: z.string().datetime(),
  })
  .strict();

export const demoAttestationEnvelopeSchema = z
  .object({
    payload: demoAttestationPayloadSchema,
    payloadDigest: sha256,
    signatureAlgorithm: z.literal('HMAC-SHA256-RT-DEMO-ATTESTATION-1'),
    signingKeyId: z.enum(['local-demo-terminal-hmac-v1', 'local-demo-verifier-hmac-v1']),
    signature: sha256,
  })
  .strict();

export type DemoAttestationPayload = z.infer<typeof demoAttestationPayloadSchema>;
export type DemoAttestationEnvelope = z.infer<typeof demoAttestationEnvelopeSchema>;
