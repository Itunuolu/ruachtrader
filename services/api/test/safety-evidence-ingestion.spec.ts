import { createHmac } from 'node:crypto';
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import {
  buildRtSafetyEvidenceSignaturePayload,
  computeRtSafetyPayloadDigest,
  RT_SAFETY_EVIDENCE_AUTHENTICATION_DOMAIN,
} from '@ruach/contracts';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { CredentialAccessService } from '../src/trading-accounts/credential-access.service';
import { safetyEvidenceEnvelopeSchema } from '../src/terminal/dto/terminal.dto';
import { TerminalService } from '../src/terminal/terminal.service';

const signingKey = 's'.repeat(40);
const hostId = '44444444-4444-4444-8444-444444444444';
const terminalInstanceId = '33333333-3333-4333-8333-333333333333';
const deploymentId = '22222222-2222-4222-8222-222222222222';
const manifestDigest = 'a'.repeat(64);
const telemetryDigest = 'b'.repeat(64);

function signedEvidence(
  overrides: Partial<{
    guardStatus: 'HEALTHY' | 'CONTAINED' | 'UNSAFE';
    reasonCode: string;
  }> = {},
) {
  const observedAt = new Date();
  const payload = {
    schemaVersion: 'RT-SAFETY-EVIDENCE-1' as const,
    hostId,
    terminalInstanceId,
    deploymentId,
    runtimeManifestDigest: manifestDigest,
    safetyEpoch: 3,
    telemetrySequence: 7,
    telemetryDigest,
    observedAt: observedAt.toISOString(),
    validUntil: new Date(observedAt.getTime() + 10_000).toISOString(),
    evidenceSequence: 11,
    guardStatus: overrides.guardStatus ?? ('HEALTHY' as const),
    runtimeState: 'STOPPED' as const,
    automatedTradingDisabled: true,
    reasonCode: overrides.reasonCode ?? 'LEASE_CURRENT_SAFE_STOPPED',
  };
  const payloadDigest = computeRtSafetyPayloadDigest(payload);
  const signaturePayload = buildRtSafetyEvidenceSignaturePayload({
    hostId,
    terminalInstanceId,
    deploymentId,
    evidenceSequence: payload.evidenceSequence,
    observedAt: payload.observedAt,
    payloadDigest,
    signingKeyId: 'local-safety-evidence-hmac-v1',
  });
  return safetyEvidenceEnvelopeSchema.parse({
    payload,
    payloadDigest,
    signatureAlgorithm: 'HMAC-SHA256-RT-SAFETY-EVIDENCE-1',
    signingKeyId: 'local-safety-evidence-hmac-v1',
    signature: createHmac('sha256', signingKey)
      .update(RT_SAFETY_EVIDENCE_AUTHENTICATION_DOMAIN, 'utf8')
      .update(signaturePayload, 'utf8')
      .digest('hex'),
  });
}

function mockPrisma() {
  const prisma = {
    safetyGuardEvidence: { findUnique: jest.fn(), create: jest.fn() },
    safetyReconciliation: { findFirst: jest.fn(), updateMany: jest.fn() },
    riskIncident: { updateMany: jest.fn() },
    terminalInstance: { updateMany: jest.fn(), update: jest.fn() },
    deployment: { findUnique: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (callback: (transaction: typeof prisma) => unknown) => callback(prisma),
  );
  return prisma;
}

function assignedDeployment() {
  return {
    terminalInstanceId,
    safetyEpoch: 3,
    terminalInstance: {
      id: terminalInstanceId,
      hostId,
      runtimeManifestDigest: manifestDigest,
      lastValidTelemetrySequence: 7,
      lastValidTelemetryDigest: telemetryDigest,
    },
  };
}

describe('TerminalService independent safety evidence ingestion', () => {
  beforeEach(() => {
    process.env['SAFETY_EVIDENCE_SIGNING_KEY'] = signingKey;
  });

  afterEach(() => {
    delete process.env['SAFETY_EVIDENCE_SIGNING_KEY'];
  });

  it('rejects unauthenticated evidence before assignment lookup', async () => {
    const prisma = mockPrisma();
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as CredentialAccessService,
    );
    const envelope = signedEvidence();

    await expect(
      service.receiveSafetyEvidence({ ...envelope, signature: '0'.repeat(64) }),
    ).rejects.toThrow('authentication failed');
    expect(prisma.deployment.findUnique).not.toHaveBeenCalled();
    expect(prisma.terminalInstance.updateMany).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INDEPENDENT_SAFETY_EVIDENCE_REJECTED',
        outcome: 'FAILED',
      }),
    );
  });

  it('atomically persists and advances exact healthy evidence', async () => {
    const prisma = mockPrisma();
    prisma.deployment.findUnique.mockResolvedValue(assignedDeployment());
    prisma.safetyGuardEvidence.findUnique.mockResolvedValue(null);
    prisma.safetyGuardEvidence.create.mockResolvedValue({ id: 'evidence-id' });
    prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as CredentialAccessService,
    );
    const envelope = signedEvidence();

    await expect(service.receiveSafetyEvidence(envelope)).resolves.toEqual({
      accepted: true,
      duplicate: false,
    });
    expect(prisma.safetyGuardEvidence.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hostId,
        terminalInstanceId,
        deploymentId,
        evidenceSequence: 11,
        telemetryDigest,
        guardStatus: 'HEALTHY',
      }),
    });
    expect(prisma.terminalInstance.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: terminalInstanceId, deploymentId }),
        data: expect.objectContaining({
          lastSafetyEvidenceId: 'evidence-id',
          lastSafetyEvidenceSequence: 11,
          lastSafetyEvidenceStatus: 'HEALTHY',
        }),
      }),
    );
  });

  it('rejects evidence after its telemetry or safety epoch binding changes', async () => {
    const prisma = mockPrisma();
    prisma.deployment.findUnique.mockResolvedValue({
      ...assignedDeployment(),
      safetyEpoch: 4,
    });
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(service.receiveSafetyEvidence(signedEvidence())).rejects.toThrow(
      'binding is stale',
    );
    expect(prisma.safetyGuardEvidence.create).not.toHaveBeenCalled();
  });

  it('atomically completes an issued reconciliation and leaves the deployment stopped', async () => {
    const prisma = mockPrisma();
    const now = new Date();
    prisma.deployment.findUnique.mockResolvedValue(assignedDeployment());
    prisma.safetyGuardEvidence.findUnique.mockResolvedValue(null);
    prisma.safetyGuardEvidence.create.mockResolvedValue({ id: 'evidence-id' });
    prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    prisma.safetyReconciliation.findFirst.mockResolvedValue({
      id: '88888888-8888-4888-8888-888888888888',
      status: 'ISSUED',
      version: 2,
      requestedBy: '11111111-1111-4111-8111-111111111111',
      authorizationExpiresAt: new Date(now.getTime() + 10_000),
    });
    prisma.safetyReconciliation.updateMany.mockResolvedValue({ count: 1 });
    prisma.riskIncident.updateMany.mockResolvedValue({ count: 1 });
    prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    prisma.terminalInstance.update.mockResolvedValue({});
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      audit as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(
      service.receiveSafetyEvidence(
        signedEvidence({
          reasonCode: 'RECONCILIATION_SAFE_STOPPED',
        }),
      ),
    ).resolves.toEqual({ accepted: true, duplicate: false });
    expect(prisma.safetyReconciliation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'COMPLETED',
          resultEvidenceId: 'evidence-id',
        }),
      }),
    );
    expect(prisma.deployment.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: deploymentId,
        status: 'QUARANTINED',
        safetyEpoch: 3,
      }),
      data: expect.objectContaining({
        status: 'STOPPED',
        eaStatus: 'STOPPED',
        safetyEpoch: { increment: 1 },
      }),
    });
    // Resolving releases the key, so a later breach of the same rule opens a
    // new incident instead of joining the resolved one.
    expect(prisma.riskIncident.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deploymentId, status: 'ACKNOWLEDGED' },
        data: expect.objectContaining({ status: 'RESOLVED', activeKey: null }),
      }),
    );
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'SAFETY_RECONCILIATION_COMPLETED' }),
    );
  });

  it('rejects reconciliation evidence without a current issued authorization', async () => {
    const prisma = mockPrisma();
    prisma.deployment.findUnique.mockResolvedValue(assignedDeployment());
    prisma.safetyGuardEvidence.findUnique.mockResolvedValue(null);
    prisma.safetyReconciliation.findFirst.mockResolvedValue(null);
    const service = new TerminalService(
      prisma as unknown as PrismaClient,
      { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink,
      {} as CredentialAccessService,
    );

    await expect(
      service.receiveSafetyEvidence(
        signedEvidence({
          reasonCode: 'RECONCILIATION_SAFE_STOPPED',
        }),
      ),
    ).rejects.toThrow('authorization is absent or stale');
    expect(prisma.safetyGuardEvidence.create).not.toHaveBeenCalled();
  });
});
