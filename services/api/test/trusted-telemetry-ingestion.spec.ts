import { createHmac } from 'node:crypto';
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import {
  buildRtTelemetrySignaturePayload,
  computeRtTelemetryPayloadDigest,
  RT_TELEMETRY_AUTHENTICATION_DOMAIN,
} from '@ruach/contracts';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { CredentialAccessService } from '../src/trading-accounts/credential-access.service';
import { trustedSnapshotEnvelopeSchema } from '../src/terminal/dto/terminal.dto';
import { TerminalService } from '../src/terminal/terminal.service';

const signingKey = 't'.repeat(40);
const safetyLeaseSigningKey = 'l'.repeat(40);
const reconciliationSigningKey = 'r'.repeat(40);
const deploymentId = '22222222-2222-4222-8222-222222222222';
const terminalInstanceId = '33333333-3333-4333-8333-333333333333';

function signedEnvelope() {
  const payload = {
    schemaVersion: 'RT-TELEMETRY-1' as const,
    terminalInstanceId,
    deploymentId,
    sequence: 7,
    capturedAt: new Date().toISOString(),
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
  const payloadDigest = computeRtTelemetryPayloadDigest(payload);
  const signaturePayload = buildRtTelemetrySignaturePayload({
    terminalId: terminalInstanceId,
    deploymentId,
    sequence: payload.sequence,
    capturedAt: payload.capturedAt,
    payloadDigest,
    signingKeyId: 'local-telemetry-hmac-v1',
  });
  return trustedSnapshotEnvelopeSchema.parse({
    payload,
    payloadDigest,
    signatureAlgorithm: 'HMAC-SHA256-RT-TELEMETRY-1',
    signingKeyId: 'local-telemetry-hmac-v1',
    signature: createHmac('sha256', signingKey)
      .update(RT_TELEMETRY_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex'),
  });
}

function mockPrisma() {
  const prisma = {
    deployment: { findUnique: jest.fn(), update: jest.fn() },
    terminalInstance: { findUnique: jest.fn(), updateMany: jest.fn() },
    safetyReconciliation: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    accountSnapshot: { findUnique: jest.fn(), create: jest.fn() },
    positionSnapshot: { createMany: jest.fn() },
    orderSnapshot: { createMany: jest.fn() },
    dealSnapshot: { createMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (callback: (transaction: typeof prisma) => unknown) => callback(prisma),
  );
  return prisma;
}

describe('TerminalService trusted telemetry ingestion', () => {
  beforeEach(() => {
    process.env['TELEMETRY_SIGNING_KEY'] = signingKey;
    process.env['SAFETY_LEASE_SIGNING_KEY'] = safetyLeaseSigningKey;
  });

  afterEach(() => {
    delete process.env['TELEMETRY_SIGNING_KEY'];
    delete process.env['SAFETY_LEASE_SIGNING_KEY'];
    delete process.env['SAFETY_RECONCILIATION_SIGNING_KEY'];
  });

  it('does not refresh health or inspect assignments for invalid signatures', async () => {
    const prisma = mockPrisma();
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as CredentialAccessService,
    );
    const envelope = signedEnvelope();

    await expect(
      service.receiveTrustedSnapshot({ ...envelope, signature: '0'.repeat(64) }),
    ).rejects.toThrow('authentication failed');
    expect(prisma.deployment.findUnique).not.toHaveBeenCalled();
    expect(prisma.terminalInstance.updateMany).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TRUSTED_TELEMETRY_REJECTED', outcome: 'FAILED' }),
    );
  });

  it('atomically advances the trusted sequence and persists the bound snapshot', async () => {
    const prisma = mockPrisma();
    prisma.deployment.findUnique.mockResolvedValue({
      terminalInstanceId,
      safetyEpoch: 3,
      terminalInstance: {
        id: terminalInstanceId,
        hostId: '44444444-4444-4444-8444-444444444444',
        runtimeManifestDigest: 'a'.repeat(64),
      },
      account: {
        brokerServer: {
          isDemo: true,
          name: 'Deriv-Demo',
          broker: { name: 'Deriv' },
        },
      },
    });
    prisma.accountSnapshot.findUnique.mockResolvedValue(null);
    prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as CredentialAccessService,
    );
    const envelope = signedEnvelope();

    await expect(service.receiveTrustedSnapshot(envelope)).resolves.toEqual({
      accepted: true,
      duplicate: false,
      safetyLease: expect.objectContaining({
        payload: expect.objectContaining({
          terminalInstanceId,
          deploymentId,
          safetyEpoch: 3,
          telemetrySequence: 7,
          telemetryDigest: envelope.payloadDigest,
          authorizedRuntimeState: 'STOPPED',
        }),
      }),
    });
    expect(prisma.terminalInstance.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: terminalInstanceId, deploymentId }),
        data: expect.objectContaining({
          lastValidTelemetrySequence: 7,
          lastValidTelemetryDigest: envelope.payloadDigest,
        }),
      }),
    );
    expect(prisma.accountSnapshot.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        deploymentId,
        terminalInstanceId,
        payloadDigest: envelope.payloadDigest,
        sequence: 7,
        isDemo: true,
      }),
    });
    expect(prisma.deployment.update).toHaveBeenCalledWith({
      where: { id: deploymentId },
      data: { terminalStatus: 'ONLINE' },
    });
  });

  it('accepts exact duplicate delivery idempotently without refreshing health', async () => {
    const prisma = mockPrisma();
    const envelope = signedEnvelope();
    prisma.deployment.findUnique.mockResolvedValue({
      terminalInstanceId,
      safetyEpoch: 3,
      terminalInstance: {
        id: terminalInstanceId,
        hostId: '44444444-4444-4444-8444-444444444444',
        runtimeManifestDigest: 'a'.repeat(64),
        lastValidTelemetrySequence: 8,
        lastValidTelemetryDigest: 'c'.repeat(64),
      },
      account: {
        brokerServer: {
          isDemo: true,
          name: 'Deriv-Demo',
          broker: { name: 'Deriv' },
        },
      },
    });
    prisma.accountSnapshot.findUnique.mockResolvedValue({
      terminalInstanceId,
      payloadDigest: envelope.payloadDigest,
    });
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(service.receiveTrustedSnapshot(envelope)).resolves.toEqual({
      accepted: true,
      duplicate: true,
      safetyLease: null,
    });
    expect(prisma.terminalInstance.updateMany).not.toHaveBeenCalled();
    expect(prisma.accountSnapshot.create).not.toHaveBeenCalled();
    expect(prisma.deployment.update).not.toHaveBeenCalled();
  });

  it('rejects a sequence that loses the transactional monotonicity fence', async () => {
    const prisma = mockPrisma();
    prisma.deployment.findUnique.mockResolvedValue({
      terminalInstanceId,
      account: {
        brokerServer: {
          isDemo: true,
          name: 'Deriv-Demo',
          broker: { name: 'Deriv' },
        },
      },
    });
    prisma.accountSnapshot.findUnique.mockResolvedValue(null);
    prisma.terminalInstance.updateMany.mockResolvedValue({ count: 0 });
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(service.receiveTrustedSnapshot(signedEnvelope())).rejects.toThrow(
      'stale or replayed',
    );
    expect(prisma.accountSnapshot.create).not.toHaveBeenCalled();
    expect(prisma.deployment.update).not.toHaveBeenCalled();
  });

  it('issues a one-time reconciliation authorization bound to the accepted snapshot', async () => {
    process.env['SAFETY_RECONCILIATION_SIGNING_KEY'] = reconciliationSigningKey;
    const prisma = mockPrisma();
    const hostId = '44444444-4444-4444-8444-444444444444';
    const reconciliationId = '55555555-5555-4555-8555-555555555555';
    const manifestDigest = 'a'.repeat(64);
    const envelope = signedEnvelope();
    prisma.deployment.findUnique.mockResolvedValue({
      terminalInstanceId,
      safetyEpoch: 3,
      terminalInstance: {
        id: terminalInstanceId,
        hostId,
        runtimeManifestDigest: manifestDigest,
      },
      account: {
        brokerServer: {
          isDemo: true,
          name: 'Deriv-Demo',
          broker: { name: 'Deriv' },
        },
      },
    });
    prisma.accountSnapshot.findUnique.mockResolvedValue(null);
    prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    prisma.terminalInstance.findUnique.mockResolvedValue({
      id: terminalInstanceId,
      deploymentId,
      hostId,
      runtimeManifestDigest: manifestDigest,
      lastValidTelemetrySequence: 7,
      lastValidTelemetryDigest: envelope.payloadDigest,
      lastSafetyEvidenceStatus: 'CONTAINED',
      lastSafetyEpoch: 3,
      lastSafetyManifestDigest: manifestDigest,
    });
    prisma.safetyReconciliation.findFirst.mockResolvedValue({
      id: reconciliationId,
      deploymentId,
      terminalInstanceId,
      hostId,
      runtimeManifestDigest: manifestDigest,
      safetyEpoch: 3,
      status: 'PENDING',
      requestedAt: new Date(),
      requestExpiresAt: new Date(Date.now() + 60_000),
    });
    prisma.safetyReconciliation.updateMany.mockResolvedValue({ count: 1 });
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(service.receiveTrustedSnapshot(envelope)).resolves.toEqual(
      expect.objectContaining({
        safetyReconciliationAuthorization: expect.objectContaining({
          payload: expect.objectContaining({
            reconciliationId,
            hostId,
            terminalInstanceId,
            deploymentId,
            telemetrySequence: 7,
            telemetryDigest: envelope.payloadDigest,
            pendingOrderCount: 0,
            safetyActionsConfirmed: true,
            authorizedTargetState: 'STOPPED',
          }),
        }),
      }),
    );
    expect(prisma.safetyReconciliation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'ISSUED',
          telemetrySequence: 7,
          telemetryDigest: envelope.payloadDigest,
        }),
      }),
    );
  });
});
