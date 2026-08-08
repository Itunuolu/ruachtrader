import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import { RiskService } from '../src/risk/risk.service';

function createHarness() {
  const prisma = {
    deployment: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    accountSnapshot: {
      findFirst: jest.fn(),
    },
    riskPolicy: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    riskIncident: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    safetyReconciliation: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    terminalInstance: {
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(
    async (callback: (transaction: typeof prisma) => unknown) => callback(prisma),
  );
  const audit = { append: jest.fn().mockResolvedValue('audit-id') };
  return {
    prisma,
    audit,
    service: new RiskService(prisma as unknown as PrismaClient, audit as unknown as AuditSink),
  };
}

describe('RiskService ownership and evidence invalidation', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const deploymentId = '33333333-3333-4333-8333-333333333333';
  const policyId = '44444444-4444-4444-8444-444444444444';
  const incidentId = '55555555-5555-4555-8555-555555555555';
  const terminalId = '66666666-6666-4666-8666-666666666666';
  const hostId = '77777777-7777-4777-8777-777777777777';
  const reconciliationId = '88888888-8888-4888-8888-888888888888';

  it('rejects cross-user policy creation before inspecting existing policies', async () => {
    const harness = createHarness();
    harness.prisma.deployment.findUnique.mockResolvedValue({ userId: otherId });

    await expect(
      harness.service.createPolicy(ownerId, {
        deploymentId,
        currency: 'USD',
        allowedSymbols: [],
        terminalOfflineThreshold: 15,
        evaluationIntervalSec: 5,
      }),
    ).rejects.toThrow('Risk resource not found');
    expect(harness.prisma.riskPolicy.findUnique).not.toHaveBeenCalled();
    expect(harness.prisma.riskPolicy.create).not.toHaveBeenCalled();
  });

  it('invalidates prior passing risk evidence when an owner changes policy limits', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue({
      id: policyId,
      deploymentId,
    });
    harness.prisma.deployment.findUnique.mockResolvedValue({ userId: ownerId });
    harness.prisma.riskPolicy.update.mockResolvedValue({
      id: policyId,
      deploymentId,
      version: 5,
    });

    await harness.service.updatePolicy(ownerId, policyId, {
      equityFloor: '6000',
    });

    expect(harness.prisma.riskPolicy.update).toHaveBeenCalledWith({
      where: { id: policyId },
      data: expect.objectContaining({
        equityFloor: '6000',
        version: { increment: 1 },
      }),
    });
    expect(harness.prisma.terminalInstance.updateMany).toHaveBeenCalledWith({
      where: { deploymentId },
      data: {
        lastPassedRiskEvaluationAt: null,
        lastPassedRiskEvaluationId: null,
        lastPassedRiskSnapshotDigest: null,
        lastPassedRiskPolicyVersion: null,
      },
    });
  });

  it('rejects a cross-user incident acknowledgment', async () => {
    const harness = createHarness();
    harness.prisma.riskIncident.findUnique.mockResolvedValue({
      id: '55555555-5555-4555-8555-555555555555',
      deploymentId,
      status: 'OPEN',
    });
    harness.prisma.deployment.findUnique.mockResolvedValue({ userId: otherId });

    await expect(
      harness.service.acknowledgeIncident(ownerId, '55555555-5555-4555-8555-555555555555'),
    ).rejects.toThrow('Risk resource not found');
  });

  it('creates an idempotent reconciliation request only from current safe evidence', async () => {
    const harness = createHarness();
    const now = new Date();
    const digest = 'a'.repeat(64);
    const manifestDigest = 'b'.repeat(64);
    const incident = {
      id: incidentId,
      deploymentId,
      status: 'ACKNOWLEDGED',
    };
    harness.prisma.riskIncident.findUnique.mockResolvedValue(incident);
    harness.prisma.deployment.findUnique
      .mockResolvedValueOnce({ userId: ownerId })
      .mockResolvedValueOnce({
        id: deploymentId,
        status: 'QUARANTINED',
        safetyEpoch: 4,
        terminalInstanceId: terminalId,
        terminalInstance: {
          id: terminalId,
          hostId,
          runtimeManifestDigest: manifestDigest,
          lastValidTelemetrySequence: 9,
          lastValidTelemetryDigest: digest,
          lastSafetyEvidenceStatus: 'CONTAINED',
          lastSafetyEvidenceAt: now,
          lastSafetyManifestDigest: manifestDigest,
          lastSafetyEpoch: 4,
          lastSafetyTelemetryDigest: digest,
          lastPassedRiskEvaluationAt: now,
          lastPassedRiskEvaluationId: '99999999-9999-4999-8999-999999999999',
          lastPassedRiskSnapshotDigest: digest,
          lastPassedRiskPolicyVersion: 3,
        },
      });
    harness.prisma.safetyReconciliation.findUnique.mockResolvedValue(null);
    harness.prisma.safetyReconciliation.findFirst.mockResolvedValue(null);
    harness.prisma.safetyReconciliation.updateMany.mockResolvedValue({ count: 0 });
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue({
      payloadDigest: digest,
      capturedAt: now,
      connected: true,
      isDemo: true,
      accountMode: 'HEDGING',
      automatedTrading: false,
      pendingOrderCount: 0,
    });
    harness.prisma.riskPolicy.findUnique.mockResolvedValue({
      deploymentId,
      status: 'ACTIVE',
      version: 3,
    });
    harness.prisma.riskIncident.findMany.mockResolvedValue([
      {
        ...incident,
        actions: [
          { actionType: 'DISABLE_AUTOMATED_TRADING', status: 'EXECUTED' },
          { actionType: 'STOP_TERMINAL', status: 'EXECUTED' },
          { actionType: 'CANCEL_PENDING_ORDERS', status: 'EXECUTED' },
        ],
      },
    ]);
    harness.prisma.safetyReconciliation.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: reconciliationId,
        status: 'PENDING',
        requestedAt: now,
        completedAt: null,
        ...data,
      }),
    );

    await expect(
      harness.service.resolveIncident(ownerId, incidentId, 'TRADER', 'reconcile-request-1'),
    ).resolves.toEqual(
      expect.objectContaining({
        id: reconciliationId,
        requestedIncidentId: incidentId,
        deploymentId,
        status: 'PENDING',
      }),
    );
    expect(harness.prisma.safetyReconciliation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        requestedIncidentId: incidentId,
        deploymentId,
        terminalInstanceId: terminalId,
        hostId,
        requestedBy: ownerId,
        runtimeManifestDigest: manifestDigest,
        safetyEpoch: 4,
      }),
    });
  });

  it('rejects reconciliation while a required containment action is unconfirmed', async () => {
    const harness = createHarness();
    const now = new Date();
    const digest = 'a'.repeat(64);
    const incident = { id: incidentId, deploymentId, status: 'ACKNOWLEDGED' };
    harness.prisma.riskIncident.findUnique.mockResolvedValue(incident);
    harness.prisma.deployment.findUnique
      .mockResolvedValueOnce({ userId: ownerId })
      .mockResolvedValueOnce({
        id: deploymentId,
        status: 'QUARANTINED',
        safetyEpoch: 1,
        terminalInstanceId: terminalId,
        terminalInstance: {
          id: terminalId,
          hostId,
          runtimeManifestDigest: 'b'.repeat(64),
          lastValidTelemetrySequence: 1,
          lastValidTelemetryDigest: digest,
          lastSafetyEvidenceStatus: 'CONTAINED',
          lastSafetyEvidenceAt: now,
          lastSafetyManifestDigest: 'b'.repeat(64),
          lastSafetyEpoch: 1,
          lastSafetyTelemetryDigest: digest,
          lastPassedRiskEvaluationAt: now,
          lastPassedRiskEvaluationId: reconciliationId,
          lastPassedRiskSnapshotDigest: digest,
          lastPassedRiskPolicyVersion: 1,
        },
      });
    harness.prisma.safetyReconciliation.findUnique.mockResolvedValue(null);
    harness.prisma.safetyReconciliation.findFirst.mockResolvedValue(null);
    harness.prisma.safetyReconciliation.updateMany.mockResolvedValue({ count: 0 });
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue({
      payloadDigest: digest,
      capturedAt: now,
      connected: true,
      isDemo: true,
      accountMode: 'HEDGING',
      automatedTrading: false,
      pendingOrderCount: 0,
    });
    harness.prisma.riskPolicy.findUnique.mockResolvedValue({
      deploymentId,
      status: 'ACTIVE',
      version: 1,
    });
    harness.prisma.riskIncident.findMany.mockResolvedValue([
      {
        ...incident,
        actions: [
          { actionType: 'DISABLE_AUTOMATED_TRADING', status: 'EXECUTED' },
          { actionType: 'STOP_TERMINAL', status: 'EXECUTED' },
          { actionType: 'CANCEL_PENDING_ORDERS', status: 'PENDING' },
        ],
      },
    ]);

    await expect(
      harness.service.resolveIncident(ownerId, incidentId, 'TRADER', 'blocked-request'),
    ).rejects.toThrow('Confirmed containment actions are required');
    expect(harness.prisma.safetyReconciliation.create).not.toHaveBeenCalled();
    expect(harness.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SAFETY_RECONCILIATION_REJECTED',
        outcome: 'REJECTED',
        reasonCode: 'PRECONDITION_FAILED',
      }),
    );
  });

  it('returns the winning request when identical reconciliation admission races', async () => {
    const harness = createHarness();
    const now = new Date();
    const incident = { id: incidentId, deploymentId, status: 'ACKNOWLEDGED' };
    const winning = {
      id: reconciliationId,
      requestedIncidentId: incidentId,
      deploymentId,
      status: 'PENDING',
      requestedAt: now,
      requestExpiresAt: new Date(now.getTime() + 60_000),
      completedAt: null,
    };
    harness.prisma.riskIncident.findUnique.mockResolvedValue(incident);
    harness.prisma.deployment.findUnique.mockResolvedValue({ userId: ownerId });
    harness.prisma.safetyReconciliation.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(winning);
    harness.prisma.$transaction.mockRejectedValue({ code: 'P2002' });

    await expect(
      harness.service.resolveIncident(ownerId, incidentId, 'TRADER', 'same-racing-key'),
    ).resolves.toEqual(winning);
  });
});
