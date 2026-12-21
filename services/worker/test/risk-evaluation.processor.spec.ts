import { jest } from '@jest/globals';
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { Queue } from 'bullmq';
import { processRiskEvaluation } from '../src/risk-evaluation.processor.js';

const POLICY_ID = '11111111-1111-4111-8111-111111111111';
const DEPLOYMENT_ID = '22222222-2222-4222-8222-222222222222';
const TERMINAL_ID = '33333333-3333-4333-8333-333333333333';
const SNAPSHOT_ID = '44444444-4444-4444-8444-444444444444';
const DIGEST = 'a'.repeat(64);

function policy() {
  return {
    id: POLICY_ID,
    deploymentId: DEPLOYMENT_ID,
    status: 'ACTIVE',
    version: 3,
    currency: 'USD',
    maxDailyLoss: null,
    maxAccountDrawdown: '1000',
    maxTotalOpenVolume: '10',
    maxPositionCount: 10,
    maxPendingOrderCount: 10,
    maxPendingOrderVolume: '5',
    equityFloor: '5000',
    marginLevelFloor: '100',
    allowedSymbols: [],
    terminalOfflineThreshold: 15,
  };
}

function trustedDeployment() {
  return {
    id: DEPLOYMENT_ID,
    userId: '55555555-5555-4555-8555-555555555555',
    terminalInstanceId: TERMINAL_ID,
    terminalInstance: {
      id: TERMINAL_ID,
      lastValidTelemetrySequence: 7,
      lastValidTelemetryDigest: DIGEST,
    },
  };
}

function trustedSnapshot() {
  return {
    id: SNAPSHOT_ID,
    terminalInstanceId: TERMINAL_ID,
    payloadDigest: DIGEST,
    sequence: 7,
    connected: true,
    isDemo: true,
    accountMode: 'HEDGING',
    currency: 'USD',
    capturedAt: new Date(),
    positionCount: 0,
    pendingOrderCount: 0,
    totalOpenVolume: '0',
    dailyLoss: null,
    currentDrawdown: '0',
    equity: '10000',
    marginLevel: '500',
    balance: '10000',
  };
}

function createHarness() {
  const operation = () => jest.fn<(input: unknown) => Promise<unknown>>();
  const transaction =
    jest.fn<(callback: (transactionClient: unknown) => Promise<unknown>) => Promise<unknown>>();
  const outboxCreate = operation();
  const prisma = {
    riskPolicy: { findUnique: operation() },
    deployment: {
      findUnique: operation(),
      updateMany: operation(),
    },
    accountSnapshot: { findFirst: operation() },
    positionSnapshot: { findMany: operation() },
    orderSnapshot: { findMany: operation() },
    riskEvaluation: {
      findUnique: operation(),
      create: operation(),
    },
    terminalInstance: { updateMany: operation() },
    riskIncident: {
      findUnique: operation(),
      create: operation(),
    },
    deploymentCommand: {
      findMany: operation(),
      create: operation(),
    },
    riskAction: { create: operation() },
    deploymentEvent: { create: operation() },
    outboxMessage: {
      // Echoes the row it is asked to write, as the database would return it.
      create: outboxCreate,
      updateMany: operation().mockResolvedValue({ count: 1 }),
    },
    $transaction: transaction,
    $executeRaw:
      jest.fn<(strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>>(),
  };
  outboxCreate.mockImplementation(async (rawInput: unknown) => {
    const input = rawInput as { data: Record<string, unknown> };
    return { id: `outbox-${String(input.data['jobId'])}`, ...input.data };
  });
  transaction.mockImplementation(async (callback) => callback(prisma));
  const audit = {
    append: jest.fn<(input: unknown) => Promise<string>>().mockResolvedValue('audit-id'),
  };
  const notifications = {
    add: jest
      .fn<(name: string, data: unknown, options: unknown) => Promise<unknown>>()
      .mockResolvedValue(undefined),
  };
  const control = {
    add: jest
      .fn<(name: string, data: unknown, options: unknown) => Promise<unknown>>()
      .mockResolvedValue(undefined),
    getJob: jest.fn<(id: string) => Promise<unknown>>().mockResolvedValue(undefined),
  };
  return { prisma, audit, notifications, control };
}

async function run(harness: ReturnType<typeof createHarness>): Promise<void> {
  await processRiskEvaluation(
    { data: { policyId: POLICY_ID, deploymentId: DEPLOYMENT_ID } },
    harness.prisma as unknown as PrismaClient,
    harness.audit as unknown as AuditSink,
    harness.notifications as unknown as Queue,
    harness.control as unknown as Queue,
  );
}

describe('trusted risk evaluation and containment', () => {
  it('audits and stops when a policy is not active', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue({
      ...policy(),
      status: 'PAUSED',
    });

    await run(harness);

    expect(harness.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RISK_EVALUATION_SKIPPED',
        outcome: 'REJECTED',
        reasonCode: 'POLICY_NOT_ACTIVE',
      }),
    );
    expect(harness.prisma.deployment.findUnique).not.toHaveBeenCalled();
  });

  it('binds a passing evaluation to the exact trusted telemetry digest', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue(policy());
    harness.prisma.deployment.findUnique.mockResolvedValue(trustedDeployment());
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue(trustedSnapshot());
    harness.prisma.positionSnapshot.findMany.mockResolvedValue([]);
    harness.prisma.orderSnapshot.findMany.mockResolvedValue([]);
    harness.prisma.riskEvaluation.findUnique.mockResolvedValue(null);
    harness.prisma.riskEvaluation.create.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    harness.prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });

    await run(harness);

    expect(harness.prisma.riskEvaluation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        deploymentId: DEPLOYMENT_ID,
        accountSnapshotId: SNAPSHOT_ID,
        snapshotPayloadDigest: DIGEST,
        policyVersion: 3,
        inputTrusted: true,
        passed: true,
      }),
    });
    expect(harness.prisma.terminalInstance.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastPassedRiskSnapshotDigest: DIGEST,
          lastPassedRiskPolicyVersion: 3,
        }),
      }),
    );
    expect(harness.prisma.deployment.updateMany).not.toHaveBeenCalled();
    expect(harness.prisma.deploymentCommand.create).not.toHaveBeenCalled();
    expect(harness.control.add).not.toHaveBeenCalled();
  });

  it('quarantines and creates three durable safety command intents when telemetry is missing', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue(policy());
    harness.prisma.deployment.findUnique
      .mockResolvedValueOnce(trustedDeployment())
      .mockResolvedValueOnce({
        safetyEpoch: 8,
        controlPlaneEpoch: 4,
        terminalInstanceId: TERMINAL_ID,
      });
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue(null);
    harness.prisma.riskEvaluation.findUnique.mockResolvedValue(null);
    harness.prisma.riskEvaluation.create.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    harness.prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.riskIncident.findUnique.mockResolvedValue(null);
    let incident = 0;
    harness.prisma.riskIncident.create.mockImplementation(async () => {
      incident += 1;
      return { id: `incident-${incident.toString()}` };
    });
    let command = 0;
    harness.prisma.deploymentCommand.create.mockImplementation(async (rawInput: unknown) => {
      const input = rawInput as { data: { commandType: string } };
      command += 1;
      return {
        id: `command-${command.toString()}`,
        commandType: input.data.commandType,
      };
    });

    await run(harness);

    expect(harness.prisma.deployment.updateMany).toHaveBeenCalledWith({
      where: {
        id: DEPLOYMENT_ID,
        status: { notIn: ['QUARANTINED', 'TERMINATED'] },
      },
      data: expect.objectContaining({
        status: 'QUARANTINED',
        eaStatus: 'DISABLED',
        safetyEpoch: { increment: 1 },
      }),
    });
    // Containment for one policy is serialized before anything is written,
    // and an incident is found or opened by the key the database keeps unique.
    expect(harness.prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(harness.prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), POLICY_ID);
    expect(harness.prisma.riskIncident.findUnique).toHaveBeenCalledWith({
      where: { activeKey: expect.stringMatching(new RegExp(`^${POLICY_ID}:`, 'u')) },
    });
    expect(harness.prisma.riskIncident.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          activeKey: expect.stringMatching(new RegExp(`^${POLICY_ID}:`, 'u')),
        }),
      }),
    );
    expect(harness.prisma.deploymentCommand.create).toHaveBeenCalledTimes(3);
    expect(
      harness.prisma.deploymentCommand.create.mock.calls.map(
        ([input]) => (input as { data: { commandType: string } }).data.commandType,
      ),
    ).toEqual(['DISABLE_AUTOMATED_TRADING', 'STOP_EA', 'CANCEL_PENDING_ORDERS']);
    // Each command is committed with the record that delivers it, and only
    // then published.
    expect(harness.prisma.outboxMessage.create).toHaveBeenCalledTimes(3);
    expect(harness.prisma.outboxMessage.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'DEPLOYMENT_COMMAND',
        aggregateId: 'command-1',
        aggregateVersion: 1,
        eventType: 'DEPLOYMENT_COMMAND_CREATED',
        queueName: 'ruach-foundation-control',
        jobName: 'disable_automated_trading',
        jobId: 'risk-safety-command-1',
        payload: {
          commandId: 'command-1',
          deploymentId: DEPLOYMENT_ID,
          commandType: 'DISABLE_AUTOMATED_TRADING',
        },
        jobOptions: {
          attempts: 20,
          backoff: { type: 'exponential', delay: 1_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      },
    });
    expect(harness.control.add).toHaveBeenCalledTimes(3);
    expect(harness.notifications.add).toHaveBeenCalled();
  });

  it('joins the incident another evaluation already opened for the same rule', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue(policy());
    harness.prisma.deployment.findUnique
      .mockResolvedValueOnce(trustedDeployment())
      .mockResolvedValueOnce({
        safetyEpoch: 8,
        controlPlaneEpoch: 4,
        terminalInstanceId: TERMINAL_ID,
      });
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue(null);
    harness.prisma.riskEvaluation.findUnique.mockResolvedValue(null);
    harness.prisma.riskEvaluation.create.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    harness.prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.deploymentCommand.create.mockResolvedValue({ id: 'command-1' });
    harness.prisma.riskIncident.findUnique.mockResolvedValue({ id: 'incident-existing' });

    await run(harness);

    // One active incident per policy and rule, whatever evaluation finds it.
    expect(harness.prisma.riskIncident.create).not.toHaveBeenCalled();
    expect(harness.notifications.add).not.toHaveBeenCalled();
  });
  it('still publishes containment when the control queue is unreachable', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue(policy());
    harness.prisma.deployment.findUnique
      .mockResolvedValueOnce(trustedDeployment())
      .mockResolvedValueOnce({
        safetyEpoch: 8,
        controlPlaneEpoch: 4,
        terminalInstanceId: TERMINAL_ID,
      });
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue(null);
    harness.prisma.riskEvaluation.findUnique.mockResolvedValue(null);
    harness.prisma.riskEvaluation.create.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });
    harness.prisma.terminalInstance.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    harness.prisma.riskIncident.findUnique.mockResolvedValue(null);
    harness.prisma.riskIncident.create.mockResolvedValue({ id: 'incident-1' });
    harness.prisma.deploymentCommand.create.mockResolvedValue({ id: 'command-1' });
    harness.control.add.mockRejectedValue(
      Object.assign(new Error('RAW-QUEUE-ERROR-MARKER'), { code: 'ECONNREFUSED' }),
    );

    // The containment is committed; losing the queue cannot undo it.
    await expect(run(harness)).resolves.toBeUndefined();

    expect(harness.prisma.deploymentCommand.create).toHaveBeenCalledTimes(3);
    expect(harness.prisma.outboxMessage.updateMany).not.toHaveBeenCalled();
  });

  it('adds nothing when the same evidence is evaluated again', async () => {
    const harness = createHarness();
    harness.prisma.riskPolicy.findUnique.mockResolvedValue(policy());
    harness.prisma.deployment.findUnique.mockResolvedValue(trustedDeployment());
    harness.prisma.accountSnapshot.findFirst.mockResolvedValue(trustedSnapshot());
    harness.prisma.positionSnapshot.findMany.mockResolvedValue([]);
    harness.prisma.orderSnapshot.findMany.mockResolvedValue([]);
    harness.prisma.riskEvaluation.findUnique.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    });

    await run(harness);

    // The earlier run committed its commands with their outbox records, and
    // the relay re-delivers those. The evaluator must not duplicate them.
    expect(harness.prisma.riskEvaluation.create).not.toHaveBeenCalled();
    expect(harness.prisma.deploymentCommand.create).not.toHaveBeenCalled();
    expect(harness.control.add).not.toHaveBeenCalled();
  });
});
