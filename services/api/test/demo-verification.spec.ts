import { createHmac } from 'node:crypto';
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import {
  buildRtDemoAttestationSignaturePayload,
  computeRtDemoAttestationPayloadDigest,
  RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN,
  RT_DEMO_INDEPENDENT_ATTESTATION_AUTHENTICATION_DOMAIN,
} from '@ruach/contracts';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { EncryptionProvider } from '@ruach/encryption' with {
  'resolution-mode': 'import',
};
import { computeAccountLoginDigest } from '../src/trading-accounts/demo-attestation';
import { DemoVerificationService } from '../src/trading-accounts/demo-verification.service';
import { demoAttestationEnvelopeSchema } from '../src/trading-accounts/dto/demo-verification.dto';
import { refusal } from './helpers/refusal';

const assignedKey = 'assigned-demo-attestation-test-key-0001';
const independentKey = 'independent-demo-attestation-key-0002';
const lookupKey = 'account-lookup-test-key-with-32-bytes';
const verifierId = '55555555-5555-4555-8555-555555555555';
const verifierHostId = '66666666-6666-4666-8666-666666666666';
const assignedHostId = '44444444-4444-4444-8444-444444444444';
const terminalId = '33333333-3333-4333-8333-333333333333';
const deploymentId = '22222222-2222-4222-8222-222222222222';
const accountId = '11111111-1111-4111-8111-111111111111';
const challengeId = '77777777-7777-4777-8777-777777777777';
const telemetryDigest = 'a'.repeat(64);

function signedAttestation(
  sourceType: 'ASSIGNED_TERMINAL' | 'INDEPENDENT_VERIFIER',
  overrides: Record<string, unknown> = {},
) {
  const observedAt = new Date();
  const assigned = sourceType === 'ASSIGNED_TERMINAL';
  const payload = {
    schemaVersion: 'RT-DEMO-ATTESTATION-1' as const,
    challengeId,
    challengeNonce: 'challenge_nonce_value_with_at_least_32_chars',
    sourceType,
    sourceId: assigned ? terminalId : verifierId,
    sourceHostId: assigned ? assignedHostId : verifierHostId,
    accountId,
    deploymentId,
    terminalInstanceId: terminalId,
    serverName: 'Deriv-Demo',
    brokerName: 'Deriv',
    accountLoginDigest: computeAccountLoginDigest('12345678', lookupKey),
    environmentType: 'DEMO' as const,
    tradeMode: 'DEMO' as const,
    accountMode: 'HEDGING' as const,
    currency: 'USD',
    capabilityProfile: 'DERIV_MT5_HEDGING_DEMO_V1' as const,
    connected: true,
    telemetrySequence: 8,
    telemetryDigest,
    observedAt: observedAt.toISOString(),
    validUntil: new Date(observedAt.getTime() + 25_000).toISOString(),
    ...overrides,
  };
  const payloadDigest = computeRtDemoAttestationPayloadDigest(payload);
  const signingKeyId = assigned
    ? ('local-demo-terminal-hmac-v1' as const)
    : ('local-demo-verifier-hmac-v1' as const);
  const signaturePayload = buildRtDemoAttestationSignaturePayload({
    challengeId,
    sourceType,
    sourceId: payload.sourceId,
    sourceHostId: payload.sourceHostId,
    accountId,
    deploymentId,
    terminalInstanceId: terminalId,
    observedAt: payload.observedAt,
    payloadDigest,
    signingKeyId,
  });
  return demoAttestationEnvelopeSchema.parse({
    payload,
    payloadDigest,
    signatureAlgorithm: 'HMAC-SHA256-RT-DEMO-ATTESTATION-1',
    signingKeyId,
    signature: createHmac('sha256', assigned ? assignedKey : independentKey)
      .update(
        assigned
          ? RT_DEMO_ASSIGNED_ATTESTATION_AUTHENTICATION_DOMAIN
          : RT_DEMO_INDEPENDENT_ATTESTATION_AUTHENTICATION_DOMAIN,
        'utf8',
      )
      .update(signaturePayload, 'utf8')
      .digest('hex'),
  });
}

function challenge() {
  return {
    id: challengeId,
    accountId,
    deploymentId,
    terminalInstanceId: terminalId,
    assignedHostId,
    requestedBy: '88888888-8888-4888-8888-888888888888',
    status: 'PENDING',
    idempotencyKeyHash: 'b'.repeat(64),
    challengeNonce: 'challenge_nonce_value_with_at_least_32_chars',
    telemetrySequence: 8,
    telemetryDigest,
    independentVerifierId: verifierId,
    independentVerifierHostId: verifierHostId,
    claimedAt: new Date(),
    credentialDisclosedAt: new Date(),
    requestedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    completedAt: null,
    rejectedReasonCode: null,
    version: 1,
    account: {
      userId: '88888888-8888-4888-8888-888888888888',
      accountNumber: '12345678',
      brokerServer: {
        name: 'Deriv-Demo',
        isDemo: true,
        broker: { name: 'Deriv' },
      },
    },
  };
}

function mockPrisma() {
  const storedAttestations: Array<Record<string, unknown>> = [];
  const state = challenge();
  const prisma = {
    demoVerificationChallenge: {
      findUnique: jest.fn(async () => ({
        ...state,
        attestations: [...storedAttestations],
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state, data);
        return state;
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    demoAttestation: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        storedAttestations.push({ id: `evidence-${storedAttestations.length + 1}`, ...data });
        return data;
      }),
    },
    tradingAccount: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    deployment: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (callback: (transaction: typeof prisma) => unknown) => callback(prisma),
  );
  return { prisma, state, storedAttestations };
}

describe('DemoVerificationService dual Deriv demo attestation', () => {
  beforeEach(() => {
    process.env['DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY'] = assignedKey;
    process.env['INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY'] = independentKey;
    process.env['ACCOUNT_ATTESTATION_LOOKUP_KEY'] = lookupKey;
    process.env['INDEPENDENT_DEMO_VERIFIER_ID'] = verifierId;
    process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'] = verifierHostId;
  });

  afterEach(() => {
    delete process.env['DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY'];
    delete process.env['INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY'];
    delete process.env['ACCOUNT_ATTESTATION_LOOKUP_KEY'];
    delete process.env['INDEPENDENT_DEMO_VERIFIER_ID'];
    delete process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'];
  });

  it('authenticates before challenge lookup', async () => {
    const { prisma } = mockPrisma();
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new DemoVerificationService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as EncryptionProvider,
    );
    const envelope = signedAttestation('ASSIGNED_TERMINAL');

    await expect(
      service.receiveAttestation({ ...envelope, signature: '0'.repeat(64) }),
    ).rejects.toThrow('authentication failed');
    expect(prisma.demoVerificationChallenge.findUnique).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEMO_ATTESTATION_REJECTED',
        reasonCode: 'AUTHENTICITY_INVALID',
      }),
    );
  });

  it('requires both matching sources before activating the account', async () => {
    const { prisma } = mockPrisma();
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new DemoVerificationService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as EncryptionProvider,
    );

    await expect(
      service.receiveAttestation(signedAttestation('ASSIGNED_TERMINAL')),
    ).resolves.toEqual({ accepted: true, duplicate: false, verified: false });
    expect(prisma.tradingAccount.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ verificationStatus: 'VERIFYING' }),
      }),
    );

    await expect(
      service.receiveAttestation(signedAttestation('INDEPENDENT_VERIFIER')),
    ).resolves.toEqual({ accepted: true, duplicate: false, verified: true });
    expect(prisma.tradingAccount.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED_DEMO',
          verifiedTradeMode: 'DEMO',
          verifiedAccountMode: 'HEDGING',
        }),
      }),
    );
    expect(audit.append).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'DEMO_VERIFICATION_SUCCEEDED' }),
    );
  });

  it('rejects signed REAL evidence and fails the account closed', async () => {
    const { prisma } = mockPrisma();
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new DemoVerificationService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as EncryptionProvider,
    );

    await expect(
      service.receiveAttestation(
        signedAttestation('INDEPENDENT_VERIFIER', {
          environmentType: 'REAL',
          tradeMode: 'REAL',
        }),
      ),
    ).rejects.toThrow('NOT_DERIV_HEDGING_DEMO');
    expect(prisma.tradingAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'ERROR',
          verificationStatus: 'REJECTED',
        }),
      }),
    );
  });

  it('rejects a verifier that reuses the assigned host identity', async () => {
    const { prisma } = mockPrisma();
    const service = new DemoVerificationService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as EncryptionProvider,
    );

    await expect(
      service.receiveAttestation(
        signedAttestation('INDEPENDENT_VERIFIER', { sourceHostId: assignedHostId }),
      ),
    ).rejects.toThrow('INDEPENDENT_SOURCE_MISMATCH');
  });
});

// A verification challenge is asked for an account and a deployment, each
// named by the client. Another trader's is answered exactly as an absent one.
describe('DemoVerificationService challenge lookups', () => {
  const ownerId = '88888888-8888-4888-8888-888888888888';
  const otherUserId = '99999999-9999-4999-8999-999999999999';
  const ownAccount = {
    id: accountId,
    userId: ownerId,
    status: 'PENDING',
    credential: {},
    brokerServer: { isDemo: true, name: 'Deriv-Demo', broker: { name: 'Deriv' } },
  };

  function harness() {
    const { prisma } = mockPrisma();
    // A fresh request: nothing stored under this idempotency key.
    (prisma.demoVerificationChallenge.findUnique as jest.Mock).mockResolvedValue(null);
    const service = new DemoVerificationService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as EncryptionProvider,
    );
    const ask = () =>
      service.createChallenge(ownerId, accountId, { deploymentId }, 'challenge-key-0001');
    return { prisma, ask };
  }

  it('answers another trader account exactly as an absent one', async () => {
    const { prisma, ask } = harness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
      ...ownAccount,
      userId: otherUserId,
    });
    const foreign = await refusal(ask);

    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);
    const absent = await refusal(ask);

    expect(foreign).toEqual(absent);
    expect(prisma.deployment.findUnique).not.toHaveBeenCalled();
  });

  it('answers another trader deployment exactly as an absent one', async () => {
    const { prisma, ask } = harness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(ownAccount);
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId: otherUserId,
      accountId,
    });
    const foreign = await refusal(ask);

    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(null);
    const absent = await refusal(ask);

    expect(foreign).toEqual(absent);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('still names the mismatch for a deployment of the same trader on another account', async () => {
    const { prisma, ask } = harness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(ownAccount);
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId: ownerId,
      accountId: verifierId,
    });

    expect(await refusal(ask)).toEqual({
      status: 403,
      message: 'Deployment does not belong to this account',
    });
  });
});
