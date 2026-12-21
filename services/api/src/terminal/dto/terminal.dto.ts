import { z } from 'zod';
export {
  demoAttestationEnvelopeSchema,
  demoAttestationPayloadSchema,
} from '../../trading-accounts/dto/demo-verification.dto.js';

export const registerHostSchema = z.object({
  hostname: z.string().min(1).max(255),
  agentVersion: z.string().min(1).max(64),
  agentId: z.string().min(1).max(255),
});

export type RegisterHostInput = z.infer<typeof registerHostSchema>;

export const heartbeatSchema = z.object({
  instanceId: z.string().uuid(),
  status: z.string().min(1),
  connected: z.boolean().default(false),
  isDemo: z.boolean().default(false),
  tradeAllowed: z.boolean().default(false),
  automatedTrading: z.boolean().default(false),
  cpuUsage: z.number().optional(),
  memoryUsage: z.number().optional(),
  diskUsage: z.number().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export type HeartbeatInput = z.infer<typeof heartbeatSchema>;

export const commandResultSchema = z.object({
  status: z.enum(['completed', 'failed', 'expired', 'executing', 'outcome_unknown']),
  output: z.record(z.string(), z.unknown()).optional(),
  // Shown to the trader as the explanation of a failed command, so it is a
  // short classification rather than an unbounded dump.
  errorMessage: z.string().max(500).optional(),
});

export type CommandResultInput = z.infer<typeof commandResultSchema>;

const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/, 'Must be a valid decimal string');
const persistedDecimalString = z
  .string()
  .regex(
    /^-?(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/,
    'Must be a canonical decimal string with at most 14 integral and 6 fractional digits',
  );
const persistedNonNegativeDecimalString = persistedDecimalString.refine(
  (value) => !value.startsWith('-'),
  'Must be non-negative',
);
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const stableTicket = z.string().regex(/^[1-9]\d{0,19}$/);

const positionSchema = z.object({
  symbol: z.string().min(1).max(32),
  volume: decimalString,
  priceOpen: decimalString,
  priceCurrent: decimalString.optional(),
  profit: decimalString.optional(),
  swap: decimalString.optional(),
  type: z.enum(['BUY', 'SELL']),
  comment: z.string().optional(),
  magic: z.number().int().optional(),
  ticket: z.string().optional(),
});

const orderSchema = z.object({
  symbol: z.string().min(1).max(32),
  volume: decimalString,
  priceOpen: decimalString,
  priceCurrent: decimalString.optional(),
  stopLoss: decimalString.optional(),
  takeProfit: decimalString.optional(),
  type: z.enum(['BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP']),
  comment: z.string().optional(),
  magic: z.number().int().optional(),
  ticket: z.string().optional(),
  expiration: z.string().datetime().optional(),
});

const dealSchema = z.object({
  symbol: z.string().min(1).max(32),
  volume: decimalString,
  price: decimalString,
  profit: decimalString.optional(),
  swap: decimalString.optional(),
  commission: decimalString.optional(),
  type: z.enum(['BUY', 'SELL']),
  entry: z.enum(['ENTRY', 'EXIT', 'REVERSE']),
  ticket: z.string().optional(),
  dealTicket: z.string().optional(),
  comment: z.string().optional(),
  magic: z.number().int().optional(),
});

export const snapshotSchema = z.object({
  deploymentId: z.string().uuid(),
  sequence: z.number().int().positive(),
  capturedAt: z.string().datetime(),
  isDemo: z.boolean().default(true),
  account: z.object({
    balance: decimalString.optional(),
    equity: decimalString.optional(),
    margin: decimalString.optional(),
    marginLevel: decimalString.optional(),
    freeMargin: decimalString.optional(),
    dailyLoss: decimalString.optional(),
    dailyProfit: decimalString.optional(),
    currentDrawdown: decimalString.optional(),
    totalOpenVolume: decimalString.optional(),
    positionCount: z.number().int().optional(),
    pendingOrderCount: z.number().int().optional(),
  }),
  positions: z.array(positionSchema).default([]),
  orders: z.array(orderSchema).default([]),
  deals: z.array(dealSchema).default([]),
});

export type SnapshotInput = z.infer<typeof snapshotSchema>;

const trustedPositionSchema = z
  .object({
    symbol: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    volume: persistedNonNegativeDecimalString,
    priceOpen: persistedNonNegativeDecimalString,
    priceCurrent: persistedNonNegativeDecimalString,
    profit: persistedDecimalString,
    swap: persistedDecimalString,
    type: z.enum(['BUY', 'SELL']),
    comment: z.string().max(255).nullable(),
    magic: z.number().int().safe().nullable(),
    ticket: stableTicket,
  })
  .strict();

const trustedOrderSchema = z
  .object({
    symbol: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    volume: persistedNonNegativeDecimalString,
    priceOpen: persistedNonNegativeDecimalString,
    stopLoss: persistedNonNegativeDecimalString,
    takeProfit: persistedNonNegativeDecimalString,
    type: z.enum(['BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP']),
    comment: z.string().max(255).nullable(),
    magic: z.number().int().safe().nullable(),
    ticket: stableTicket,
    expiration: z.string().datetime().nullable(),
  })
  .strict();

const trustedDealSchema = z
  .object({
    symbol: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    volume: persistedNonNegativeDecimalString,
    price: persistedNonNegativeDecimalString,
    profit: persistedDecimalString,
    swap: persistedDecimalString,
    commission: persistedDecimalString,
    type: z.enum(['BUY', 'SELL']),
    entry: z.enum(['ENTRY', 'EXIT', 'REVERSE']),
    ticket: stableTicket,
    dealTicket: stableTicket,
    comment: z.string().max(255).nullable(),
    magic: z.number().int().safe().nullable(),
  })
  .strict();

export const trustedSnapshotPayloadSchema = z
  .object({
    schemaVersion: z.literal('RT-TELEMETRY-1'),
    terminalInstanceId: z.string().uuid(),
    deploymentId: z.string().uuid(),
    sequence: z.number().int().safe().positive(),
    capturedAt: z.string().datetime(),
    accountMode: z.enum(['HEDGING', 'NETTING']),
    connected: z.boolean(),
    isDemo: z.boolean(),
    tradeAllowed: z.boolean(),
    automatedTrading: z.boolean(),
    account: z
      .object({
        currency: z.string().regex(/^[A-Z0-9]{3,8}$/),
        balance: persistedNonNegativeDecimalString,
        equity: persistedNonNegativeDecimalString,
        margin: persistedNonNegativeDecimalString,
        marginLevel: persistedNonNegativeDecimalString.nullable(),
        freeMargin: persistedDecimalString,
        dailyLoss: persistedDecimalString.nullable(),
        dailyProfit: persistedDecimalString.nullable(),
        currentDrawdown: persistedDecimalString.nullable(),
        totalOpenVolume: persistedNonNegativeDecimalString,
        positionCount: z.number().int().safe().nonnegative(),
        pendingOrderCount: z.number().int().safe().nonnegative(),
      })
      .strict(),
    positions: z.array(trustedPositionSchema).max(10_000),
    orders: z.array(trustedOrderSchema).max(10_000),
    deals: z.array(trustedDealSchema).max(50_000),
  })
  .strict()
  .superRefine((snapshot, context) => {
    if (snapshot.account.positionCount !== snapshot.positions.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['account', 'positionCount'],
        message: 'positionCount must match the positions array',
      });
    }
    if (snapshot.account.pendingOrderCount !== snapshot.orders.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['account', 'pendingOrderCount'],
        message: 'pendingOrderCount must match the orders array',
      });
    }
    for (const [path, tickets] of [
      ['positions', snapshot.positions.map((value) => value.ticket)],
      ['orders', snapshot.orders.map((value) => value.ticket)],
      ['deals', snapshot.deals.map((value) => value.dealTicket)],
    ] as const) {
      if (new Set(tickets).size !== tickets.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [path],
          message: `${path} must contain unique stable identifiers`,
        });
      }
    }
  });

export const trustedSnapshotEnvelopeSchema = z
  .object({
    payload: trustedSnapshotPayloadSchema,
    payloadDigest: sha256,
    signatureAlgorithm: z.literal('HMAC-SHA256-RT-TELEMETRY-1'),
    signingKeyId: z.literal('local-telemetry-hmac-v1'),
    signature: sha256,
  })
  .strict();

export type TrustedSnapshotPayload = z.infer<typeof trustedSnapshotPayloadSchema>;
export type TrustedSnapshotEnvelope = z.infer<typeof trustedSnapshotEnvelopeSchema>;

export const safetyLeasePayloadSchema = z
  .object({
    schemaVersion: z.literal('RT-SAFETY-LEASE-1'),
    hostId: z.string().uuid(),
    terminalInstanceId: z.string().uuid(),
    deploymentId: z.string().uuid(),
    runtimeManifestDigest: sha256,
    safetyEpoch: z.number().int().safe().nonnegative(),
    telemetrySequence: z.number().int().safe().positive(),
    telemetryDigest: sha256,
    capturedAt: z.string().datetime(),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    automatedTrading: z.boolean(),
    authorizedRuntimeState: z.literal('STOPPED'),
    nonce: z.string().regex(/^[A-Za-z0-9_-]{22,86}$/),
  })
  .strict();

export const safetyLeaseEnvelopeSchema = z
  .object({
    payload: safetyLeasePayloadSchema,
    payloadDigest: sha256,
    signatureAlgorithm: z.literal('HMAC-SHA256-RT-SAFETY-LEASE-1'),
    signingKeyId: z.literal('local-safety-lease-hmac-v1'),
    signature: sha256,
  })
  .strict();

export const safetyEvidencePayloadSchema = z
  .object({
    schemaVersion: z.literal('RT-SAFETY-EVIDENCE-1'),
    hostId: z.string().uuid(),
    terminalInstanceId: z.string().uuid(),
    deploymentId: z.string().uuid(),
    runtimeManifestDigest: sha256,
    safetyEpoch: z.number().int().safe().nonnegative(),
    telemetrySequence: z.number().int().safe().positive(),
    telemetryDigest: sha256,
    observedAt: z.string().datetime(),
    validUntil: z.string().datetime(),
    evidenceSequence: z.number().int().safe().positive(),
    guardStatus: z.enum(['HEALTHY', 'CONTAINED', 'UNSAFE']),
    runtimeState: z.enum(['STOPPED', 'RUNNING', 'UNKNOWN']),
    automatedTradingDisabled: z.boolean(),
    reasonCode: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/),
  })
  .strict();

export const safetyEvidenceEnvelopeSchema = z
  .object({
    payload: safetyEvidencePayloadSchema,
    payloadDigest: sha256,
    signatureAlgorithm: z.literal('HMAC-SHA256-RT-SAFETY-EVIDENCE-1'),
    signingKeyId: z.literal('local-safety-evidence-hmac-v1'),
    signature: sha256,
  })
  .strict();

export const safetyReconciliationPayloadSchema = z
  .object({
    schemaVersion: z.literal('RT-SAFETY-RECONCILIATION-1'),
    reconciliationId: z.string().uuid(),
    hostId: z.string().uuid(),
    terminalInstanceId: z.string().uuid(),
    deploymentId: z.string().uuid(),
    runtimeManifestDigest: sha256,
    safetyEpoch: z.number().int().safe().nonnegative(),
    telemetrySequence: z.number().int().safe().positive(),
    telemetryDigest: sha256,
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    nonce: z.string().regex(/^[A-Za-z0-9_-]{22,86}$/),
    connected: z.literal(true),
    isDemo: z.literal(true),
    accountMode: z.literal('HEDGING'),
    automatedTradingDisabled: z.literal(true),
    pendingOrderCount: z.literal(0),
    safetyActionsConfirmed: z.literal(true),
    authorizedTargetState: z.literal('STOPPED'),
  })
  .strict();

export const safetyReconciliationEnvelopeSchema = z
  .object({
    payload: safetyReconciliationPayloadSchema,
    payloadDigest: sha256,
    signatureAlgorithm: z.literal('HMAC-SHA256-RT-SAFETY-RECONCILIATION-1'),
    signingKeyId: z.literal('local-safety-reconciliation-hmac-v1'),
    signature: sha256,
  })
  .strict();

export type SafetyLeasePayload = z.infer<typeof safetyLeasePayloadSchema>;
export type SafetyLeaseEnvelope = z.infer<typeof safetyLeaseEnvelopeSchema>;
export type SafetyEvidenceEnvelope = z.infer<typeof safetyEvidenceEnvelopeSchema>;
export type SafetyReconciliationPayload = z.infer<typeof safetyReconciliationPayloadSchema>;
export type SafetyReconciliationEnvelope = z.infer<typeof safetyReconciliationEnvelopeSchema>;
