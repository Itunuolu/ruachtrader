import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { Queue } from 'bullmq';
import { DeploymentsService } from '../src/deployments/deployments.service';

function createMockPrisma(): PrismaClient {
  return {
    deployment: {
      findUnique: jest.fn(),
    },
    deploymentCommand: {
      create: jest.fn(),
    },
    terminalInstance: {
      findFirst: jest.fn(),
    },
    accountSnapshot: {
      findUnique: jest.fn(),
    },
    riskIncident: {
      count: jest.fn(),
    },
    riskPolicy: {
      findUnique: jest.fn(),
    },
    riskEvaluation: {
      findUnique: jest.fn(),
    },
    safetyGuardEvidence: {
      findUnique: jest.fn(),
    },
    tradingAccount: {
      findUnique: jest.fn(),
    },
    demoVerificationChallenge: {
      findFirst: jest.fn(),
    },
  } as unknown as PrismaClient;
}

describe('DeploymentsService runtime manifest start binding', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const deploymentId = '22222222-2222-4222-8222-222222222222';
  const terminalInstanceId = '33333333-3333-4333-8333-333333333333';
  let prisma: ReturnType<typeof createMockPrisma>;
  let queue: Queue;
  let service: DeploymentsService;

  beforeEach(() => {
    prisma = createMockPrisma();
    queue = { add: jest.fn().mockResolvedValue(undefined) } as unknown as Queue;
    const audit = {
      append: jest.fn().mockResolvedValue('audit-id'),
    } as unknown as AuditSink;
    service = new DeploymentsService(prisma, audit, queue);
    (prisma.riskIncident.count as jest.Mock).mockResolvedValue(0);
  });

  afterEach(() => {
    delete process.env['INDEPENDENT_DEMO_VERIFIER_ID'];
    delete process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'];
  });

  it('keeps START_EA fail-closed after validating the service-owned manifest', async () => {
    (prisma.deployment.findUnique as jest.Mock)
      .mockResolvedValueOnce({
        id: deploymentId,
        userId,
        status: 'STOPPED',
        terminalInstanceId,
        version: 4,
        account: null,
        artifact: null,
      })
      .mockResolvedValueOnce({
        terminalInstanceId,
        controlPlaneEpoch: 7,
        safetyEpoch: 9,
      })
      .mockResolvedValueOnce({
        id: deploymentId,
        userId,
        status: 'STOPPED',
        terminalInstanceId,
        version: 4,
        account: null,
        artifact: null,
      });
    (prisma.terminalInstance.findFirst as jest.Mock).mockResolvedValue({
      runtimeManifestDigest: 'a'.repeat(64),
      runtimeManifestGeneration: 3,
    });
    (prisma.deploymentCommand.create as jest.Mock).mockResolvedValue({
      id: '44444444-4444-4444-8444-444444444444',
    });

    await expect(service.start(userId, deploymentId)).rejects.toThrow(
      'trusted telemetry is missing',
    );

    expect(prisma.terminalInstance.findFirst).toHaveBeenNthCalledWith(1, {
      where: { id: terminalInstanceId, deploymentId },
      select: {
        runtimeManifestDigest: true,
        runtimeManifestGeneration: true,
      },
    });
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('still blocks activation when telemetry is fresh because M7 safety evidence is incomplete', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId,
      status: 'STOPPED',
      terminalInstanceId,
      version: 4,
      account: null,
      artifact: null,
    });
    (prisma.terminalInstance.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        runtimeManifestDigest: 'a'.repeat(64),
        runtimeManifestGeneration: 3,
      })
      .mockResolvedValueOnce({
        lastValidTelemetryAt: new Date(),
        lastValidTelemetrySequence: 8,
        lastValidTelemetryDigest: 'b'.repeat(64),
        lastPassedRiskEvaluationAt: new Date(),
        lastPassedRiskEvaluationId: '66666666-6666-4666-8666-666666666666',
        lastPassedRiskSnapshotDigest: 'b'.repeat(64),
        lastPassedRiskPolicyVersion: 2,
      });
    (prisma.accountSnapshot.findUnique as jest.Mock).mockResolvedValue({
      terminalInstanceId,
      payloadDigest: 'b'.repeat(64),
      connected: true,
      isDemo: true,
      accountMode: 'HEDGING',
    });
    (prisma.riskPolicy.findUnique as jest.Mock).mockResolvedValue({
      id: '77777777-7777-4777-8777-777777777777',
      status: 'ACTIVE',
      version: 2,
    });
    (prisma.riskEvaluation.findUnique as jest.Mock).mockResolvedValue({
      deploymentId,
      policyId: '77777777-7777-4777-8777-777777777777',
      policyVersion: 2,
      snapshotPayloadDigest: 'b'.repeat(64),
      inputTrusted: true,
      passed: true,
      isStale: false,
    });

    await expect(service.start(userId, deploymentId)).rejects.toThrow(
      'current independent safety evidence is missing',
    );
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
  });

  it('validates current independent safety evidence before the remaining release blockers', async () => {
    const now = new Date();
    const manifestDigest = 'a'.repeat(64);
    const telemetryDigest = 'b'.repeat(64);
    const assignedAttestationDigest = 'c'.repeat(64);
    const independentAttestationDigest = 'd'.repeat(64);
    const accountId = '99999999-9999-4999-8999-999999999999';
    const verifierId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const verifierHostId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    process.env['INDEPENDENT_DEMO_VERIFIER_ID'] = verifierId;
    process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'] = verifierHostId;
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId,
      status: 'STOPPED',
      terminalInstanceId,
      safetyEpoch: 9,
      accountId,
      version: 4,
      account: null,
      artifact: null,
    });
    (prisma.terminalInstance.findFirst as jest.Mock)
      .mockResolvedValueOnce({
        runtimeManifestDigest: manifestDigest,
        runtimeManifestGeneration: 3,
      })
      .mockResolvedValueOnce({
        hostId: '55555555-5555-4555-8555-555555555555',
        runtimeManifestDigest: manifestDigest,
        lastValidTelemetryAt: now,
        lastValidTelemetrySequence: 8,
        lastValidTelemetryDigest: telemetryDigest,
        lastPassedRiskEvaluationAt: now,
        lastPassedRiskEvaluationId: '66666666-6666-4666-8666-666666666666',
        lastPassedRiskSnapshotDigest: telemetryDigest,
        lastPassedRiskPolicyVersion: 2,
        lastSafetyEvidenceAt: now,
        lastSafetyEvidenceId: '88888888-8888-4888-8888-888888888888',
        lastSafetyEvidenceSequence: 11,
        lastSafetyTelemetryDigest: telemetryDigest,
        lastSafetyManifestDigest: manifestDigest,
        lastSafetyEpoch: 9,
        lastSafetyEvidenceStatus: 'HEALTHY',
      });
    (prisma.accountSnapshot.findUnique as jest.Mock).mockResolvedValue({
      terminalInstanceId,
      payloadDigest: telemetryDigest,
      connected: true,
      isDemo: true,
      accountMode: 'HEDGING',
    });
    (prisma.riskPolicy.findUnique as jest.Mock).mockResolvedValue({
      id: '77777777-7777-4777-8777-777777777777',
      status: 'ACTIVE',
      version: 2,
    });
    (prisma.riskEvaluation.findUnique as jest.Mock).mockResolvedValue({
      deploymentId,
      policyId: '77777777-7777-4777-8777-777777777777',
      policyVersion: 2,
      snapshotPayloadDigest: telemetryDigest,
      inputTrusted: true,
      passed: true,
      isStale: false,
    });
    (prisma.safetyGuardEvidence.findUnique as jest.Mock).mockResolvedValue({
      hostId: '55555555-5555-4555-8555-555555555555',
      terminalInstanceId,
      deploymentId,
      runtimeManifestDigest: manifestDigest,
      safetyEpoch: 9,
      telemetrySequence: 8,
      telemetryDigest,
      evidenceSequence: 11,
      guardStatus: 'HEALTHY',
      runtimeState: 'STOPPED',
      automatedTradingDisabled: true,
      reasonCode: 'LEASE_CURRENT_SAFE_STOPPED',
      validUntil: new Date(now.getTime() + 10_000),
    });
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
      status: 'ACTIVE',
      verificationStatus: 'VERIFIED_DEMO',
      verifiedTradeMode: 'DEMO',
      verifiedAccountMode: 'HEDGING',
      assignedTerminalAttestationDigest: assignedAttestationDigest,
      independentAttestationDigest,
      verifiedAt: now,
    });
    (prisma.demoVerificationChallenge.findFirst as jest.Mock).mockResolvedValue({
      accountId,
      deploymentId,
      terminalInstanceId,
      status: 'VERIFIED',
      telemetrySequence: 8,
      telemetryDigest,
      completedAt: now,
      attestations: [
        {
          sourceType: 'ASSIGNED_TERMINAL',
          sourceId: terminalInstanceId,
          sourceHostId: '55555555-5555-4555-8555-555555555555',
          payloadDigest: assignedAttestationDigest,
          environmentType: 'DEMO',
          tradeMode: 'DEMO',
          accountMode: 'HEDGING',
          connected: true,
          accountLoginDigest: 'e'.repeat(64),
          serverName: 'Deriv-Demo',
          brokerName: 'Deriv',
          currency: 'USD',
          telemetrySequence: 8,
          telemetryDigest,
          validUntil: new Date(now.getTime() + 10_000),
        },
        {
          sourceType: 'INDEPENDENT_VERIFIER',
          sourceId: verifierId,
          sourceHostId: verifierHostId,
          payloadDigest: independentAttestationDigest,
          environmentType: 'DEMO',
          tradeMode: 'DEMO',
          accountMode: 'HEDGING',
          connected: true,
          accountLoginDigest: 'e'.repeat(64),
          serverName: 'Deriv-Demo',
          brokerName: 'Deriv',
          currency: 'USD',
          telemetrySequence: 8,
          telemetryDigest,
          validUntil: new Date(now.getTime() + 10_000),
        },
      ],
    });

    await expect(service.start(userId, deploymentId)).rejects.toThrow(
      'release evidence is not yet approved',
    );
    expect(prisma.safetyGuardEvidence.findUnique).toHaveBeenCalledWith({
      where: { id: '88888888-8888-4888-8888-888888888888' },
      select: expect.objectContaining({
        deploymentId: true,
        telemetryDigest: true,
        guardStatus: true,
      }),
    });
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
  });

  it('does not queue START_EA without a published manifest', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId,
      status: 'STOPPED',
      terminalInstanceId,
      version: 4,
      account: null,
      artifact: null,
    });
    (prisma.terminalInstance.findFirst as jest.Mock).mockResolvedValue({
      runtimeManifestDigest: null,
      runtimeManifestGeneration: null,
    });

    await expect(service.start(userId, deploymentId)).rejects.toThrow('trusted runtime manifest');
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('does not reveal another user deployment or inspect its manifest', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId: '55555555-5555-4555-8555-555555555555',
      status: 'STOPPED',
      terminalInstanceId,
      version: 4,
      account: null,
      artifact: null,
    });

    await expect(service.start(userId, deploymentId)).rejects.toThrow('Deployment not found');
    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
  });

  it('rejects client-supplied START_EA manifest parameters', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: deploymentId,
      userId,
      status: 'STOPPED',
      terminalInstanceId,
      version: 4,
      account: null,
      artifact: null,
    });

    await expect(
      service.admitCommand(userId, deploymentId, {
        type: 'START_EA',
        parameters: { runtimeManifestDigest: 'f'.repeat(64) },
      }),
    ).rejects.toThrow('parameters are service-owned');
    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
  });
});
