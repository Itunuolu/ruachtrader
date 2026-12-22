import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { Queue } from 'bullmq';
import { DeploymentsService } from '../src/deployments/deployments.service';
import { refusal } from './helpers/refusal';
import type { AdmitCommandInput } from '../src/deployments/dto/admit-command.dto';
import {
  createDeploymentSchema,
  type CreateDeploymentInput,
} from '../src/deployments/dto/create-deployment.dto';

const userId = '11111111-1111-4111-8111-111111111111';
const deploymentId = '22222222-2222-4222-8222-222222222222';
const terminalInstanceId = '33333333-3333-4333-8333-333333333333';
const commandId = '44444444-4444-4444-8444-444444444444';

function createHarness() {
  const tx = {
    deployment: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
    deploymentCommand: { create: jest.fn() },
    deploymentEvent: { create: jest.fn() },
    // Echoes the row it is asked to write, as the database would return it.
    outboxMessage: {
      create: jest.fn(async (args: { data: Record<string, unknown> }) => ({
        id: 'outbox-1',
        ...args.data,
      })),
    },
  };
  const prisma = {
    deployment: { findUnique: jest.fn() },
    deploymentCommand: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
    terminalInstance: { findFirst: jest.fn() },
    riskIncident: { count: jest.fn().mockResolvedValue(0) },
    tradingAccount: { findUnique: jest.fn() },
    eaArtifact: { findUnique: jest.fn() },
    eaVersion: { findUnique: jest.fn() },
    outboxMessage: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $transaction: jest.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  } as unknown as PrismaClient;
  const queue = { add: jest.fn().mockResolvedValue(undefined) } as unknown as Queue;
  const audit = { append: jest.fn().mockResolvedValue('audit-id') } as unknown as AuditSink;
  const service = new DeploymentsService(prisma, audit, queue);
  return { tx, prisma, queue, audit, service };
}

function ownedDeployment(status: string, ownerUserId = userId) {
  return {
    id: deploymentId,
    userId: ownerUserId,
    status,
    terminalInstanceId,
    version: 4,
    account: null,
    artifact: null,
  };
}

function currentEpochs() {
  return { controlPlaneEpoch: 7, safetyEpoch: 9, version: 4 };
}

function createdCommand() {
  return { id: commandId, correlationId: 'corr-1', status: 'CREATED' };
}

describe('DeploymentsService activation gate on the generic command endpoint', () => {
  it.each([
    ['CLOSE_POSITION', 'RUNNING'],
    ['CLOSE_ALL', 'QUARANTINED'],
    ['ENABLE_AUTOMATED_TRADING', 'RUNNING'],
  ] as const)('refuses %s for a %s deployment at the gate', async (type, status) => {
    const { prisma, queue, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment(status));
    (prisma.terminalInstance.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(
      service.admitCommand(userId, deploymentId, { type, parameters: {} }),
    ).rejects.toThrow(/^M7 activation gate:/);

    expect(prisma.terminalInstance.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('keeps commands that are not trade-affecting admissible without consulting the gate', async () => {
    const { tx, prisma, queue, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(createdCommand());

    await expect(
      service.admitCommand(userId, deploymentId, {
        type: 'CANCEL_PENDING_ORDERS',
        parameters: {},
      }),
    ).resolves.toMatchObject({ id: commandId });

    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalledTimes(1);
  });
});

describe('DeploymentsService per-action control routes', () => {
  it('admits RESTART_TERMINAL on a stopped deployment as a real command', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(createdCommand());

    const command = await service.restartTerminal(userId, deploymentId);

    expect(command).toMatchObject({ id: commandId, status: 'CREATED' });
    expect(tx.deploymentCommand.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        deploymentId,
        commandType: 'RESTART_TERMINAL',
        terminalInstanceId,
        status: 'CREATED',
        payload: {},
        controlPlaneEpoch: 7,
        safetyEpoch: 9,
      }),
    });
    // Restart is not a safety command: it must not advance the safety epoch.
    expect(tx.deployment.update).not.toHaveBeenCalled();
    expect(tx.deploymentEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'COMMAND_CREATED', commandId }),
    });
    expect(queue.add).toHaveBeenCalledWith(
      'restart_terminal',
      { commandId, deploymentId, commandType: 'RESTART_TERMINAL' },
      expect.objectContaining({ removeOnComplete: true }),
    );
    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_RESTART_TERMINAL',
        actorUserId: userId,
        targetId: commandId,
        targetOwnerUserId: userId,
        outcome: 'SUCCEEDED',
      }),
    );
  });

  it('admits DISABLE_AUTOMATED_TRADING as a safety command that advances the safety epoch', async () => {
    const { tx, prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('RUNNING'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(createdCommand());

    const command = await service.disableAutomatedTrading(userId, deploymentId);

    expect(command).toMatchObject({ id: commandId });
    expect(tx.deployment.update).toHaveBeenCalledWith({
      where: { id: deploymentId },
      data: { safetyEpoch: 10, version: 5 },
    });
    expect(tx.deploymentCommand.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        commandType: 'DISABLE_AUTOMATED_TRADING',
        safetyEpoch: 10,
      }),
    });
  });

  it('refuses CLOSE_ALL on a quarantined deployment at the activation gate and audits the refusal', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('QUARANTINED'));
    (prisma.terminalInstance.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(service.closeAllPositions(userId, deploymentId)).rejects.toThrow(
      'M7 activation gate: trusted telemetry is missing',
    );

    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_CLOSE_ALL',
        actorType: 'USER',
        actorUserId: userId,
        targetType: 'DEPLOYMENT',
        targetId: deploymentId,
        targetOwnerUserId: userId,
        outcome: 'REJECTED',
        reasonCode: 'ACTIVATION_GATE_CLOSED',
        metadataSafe: expect.objectContaining({ commandType: 'CLOSE_ALL' }),
      }),
    );
  });

  it('refuses CLOSE_ALL for a deployment that does not allow it instead of answering closed', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PENDING'));

    await expect(service.closeAllPositions(userId, deploymentId)).rejects.toThrow(
      'Command CLOSE_ALL not allowed in deployment state PENDING',
    );
    await expect(service.closePosition(userId, deploymentId, 'position-1')).rejects.toThrow(
      'Command CLOSE_POSITION not allowed in deployment state PENDING',
    );

    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledTimes(2);
    for (const call of (audit.append as jest.Mock).mock.calls) {
      expect(call[0]).toMatchObject({
        outcome: 'REJECTED',
        reasonCode: 'COMMAND_NOT_ADMISSIBLE',
        targetOwnerUserId: userId,
      });
    }
  });

  it('refuses RESTART_TERMINAL on a pending deployment and audits the refusal', async () => {
    const { tx, prisma, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PENDING'));

    await expect(service.restartTerminal(userId, deploymentId)).rejects.toThrow(
      'Command RESTART_TERMINAL not allowed in deployment state PENDING',
    );

    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_RESTART_TERMINAL',
        outcome: 'REJECTED',
        reasonCode: 'COMMAND_NOT_ADMISSIBLE',
      }),
    );
  });

  it('does not let another user act on the deployment or be recorded as its owner', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    const otherUserId = '55555555-5555-4555-8555-555555555555';
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('QUARANTINED'));

    await expect(service.closeAllPositions(otherUserId, deploymentId)).rejects.toThrow(
      'Deployment not found',
    );

    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledTimes(1);
    const draft = (audit.append as jest.Mock).mock.calls[0]?.[0] as Record<string, unknown>;
    expect(draft).toMatchObject({
      actorUserId: otherUserId,
      targetId: deploymentId,
      outcome: 'REJECTED',
      reasonCode: 'DEPLOYMENT_NOT_FOUND',
    });
    expect(draft).not.toHaveProperty('targetOwnerUserId');
  });

  it('admits STOP_EA through the stop route as a safety command with an audit event', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('RUNNING'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(createdCommand());

    const command = await service.stop(userId, deploymentId);

    expect(command).toMatchObject({ id: commandId });
    expect(tx.deployment.update).toHaveBeenCalledWith({
      where: { id: deploymentId },
      data: { safetyEpoch: 10, version: 5 },
    });
    expect(tx.deploymentEvent.create).toHaveBeenCalledTimes(1);
    expect(queue.add).toHaveBeenCalledWith(
      'stop_ea',
      { commandId, deploymentId, commandType: 'STOP_EA' },
      expect.objectContaining({ removeOnComplete: true }),
    );
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_STOP_EA',
        outcome: 'SUCCEEDED',
      }),
    );
  });

  it('refuses to stop a deployment whose EA is not running and audits the refusal', async () => {
    const { tx, prisma, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PROVISIONING'));

    await expect(service.stop(userId, deploymentId)).rejects.toThrow('EA is not running');

    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_STOP_EA',
        outcome: 'REJECTED',
        reasonCode: 'COMMAND_NOT_ADMISSIBLE',
      }),
    );
  });

  it('terminates a provisioning deployment so a trader is never left with one they cannot remove', async () => {
    const { tx, prisma, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PROVISIONING'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(createdCommand());

    const command = await service.terminate(userId, deploymentId);

    expect(command).toMatchObject({ id: commandId });
    expect(tx.deployment.update).toHaveBeenCalledWith({
      where: { id: deploymentId },
      data: { safetyEpoch: 10, version: 5 },
    });
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_TERMINATE_DEPLOYMENT',
        outcome: 'SUCCEEDED',
      }),
    );
  });

  it.each(['RUNNING', 'TERMINATED'])(
    'refuses to terminate a %s deployment: stop first, and TERMINATED is final',
    async (status) => {
      const { tx, prisma, audit, service } = createHarness();
      (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment(status));

      await expect(service.terminate(userId, deploymentId)).rejects.toThrow(
        `Command TERMINATE_DEPLOYMENT not allowed in deployment state ${status}`,
      );

      expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'REJECTED', reasonCode: 'COMMAND_NOT_ADMISSIBLE' }),
      );
    },
  );

  it('keeps the trader-facing refusal when start is attempted before the deployment is stopped', async () => {
    const { tx, prisma, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PROVISIONING'));

    await expect(service.start(userId, deploymentId)).rejects.toThrow(
      'EA can start only after demo verification and installation',
    );

    expect(prisma.terminalInstance.findFirst).not.toHaveBeenCalled();
    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'DEPLOYMENT_COMMAND_START_EA', outcome: 'REJECTED' }),
    );
  });

  it('audits a refusal made on the generic command endpoint', async () => {
    const { prisma, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PENDING'));

    await expect(
      service.admitCommand(userId, deploymentId, { type: 'CLOSE_ALL', parameters: {} }),
    ).rejects.toThrow('Command CLOSE_ALL not allowed in deployment state PENDING');

    expect(audit.append).toHaveBeenCalledTimes(1);
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DEPLOYMENT_COMMAND_CLOSE_ALL',
        outcome: 'REJECTED',
        reasonCode: 'COMMAND_NOT_ADMISSIBLE',
      }),
    );
  });

  it('returns the original command when a per-action route is retried with the same Idempotency-Key', async () => {
    const { tx, prisma, queue, audit, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    const original = { id: commandId, deploymentId, commandType: 'RESTART_TERMINAL' };
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue(original);

    const command = await service.restartTerminal(userId, deploymentId, 'retry-key');

    expect(command).toMatchObject({ id: commandId, commandType: 'RESTART_TERMINAL' });
    expect(prisma.deploymentCommand.findUnique).toHaveBeenCalledWith({
      where: { idempotencyKeyHash: 'retry-key' },
    });
    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it.each(['NONSENSICAL', 'toString'])(
    'never writes client-supplied command text %s into the audit record',
    async (requestedType) => {
      const { tx, prisma, audit, service } = createHarness();
      (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));

      await expect(
        service.admitCommand(userId, deploymentId, {
          type: requestedType as AdmitCommandInput['type'],
          parameters: {},
        }),
      ).rejects.toThrow('Unknown command type');

      expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DEPLOYMENT_COMMAND_UNKNOWN',
          outcome: 'REJECTED',
          reasonCode: 'COMMAND_FORBIDDEN',
          metadataSafe: expect.objectContaining({
            commandType: 'UNKNOWN',
            reason: 'Unknown command type',
          }),
        }),
      );
    },
  );
});

describe('DeploymentsService outbox delivery', () => {
  function stubAdmissibleRestart() {
    const harness = createHarness();
    (harness.prisma.deployment.findUnique as jest.Mock).mockResolvedValue(
      ownedDeployment('STOPPED'),
    );
    harness.tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    harness.tx.deploymentCommand.create.mockResolvedValue(createdCommand());
    return harness;
  }

  it('records the delivery row in the same transaction as the command, then publishes it', async () => {
    const { tx, prisma, queue, service } = stubAdmissibleRestart();

    await service.restartTerminal(userId, deploymentId);

    expect(tx.outboxMessage.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'DEPLOYMENT_COMMAND',
        aggregateId: commandId,
        aggregateVersion: 1,
        eventType: 'DEPLOYMENT_COMMAND_CREATED',
        queueName: 'ruach-foundation-control',
        jobName: 'restart_terminal',
        jobId: `restart_terminal-${commandId}`,
        payload: { commandId, deploymentId, commandType: 'RESTART_TERMINAL' },
        jobOptions: { removeOnComplete: true, removeOnFail: false },
      },
    });
    expect(queue.add).toHaveBeenCalledWith(
      'restart_terminal',
      { commandId, deploymentId, commandType: 'RESTART_TERMINAL' },
      { removeOnComplete: true, removeOnFail: false, jobId: `restart_terminal-${commandId}` },
    );
    expect(prisma.outboxMessage.updateMany).toHaveBeenCalledWith({
      where: { id: 'outbox-1', status: { in: ['PENDING', 'PUBLISHING'] } },
      data: expect.objectContaining({ status: 'PUBLISHED' }),
    });
  });

  it('keeps an admitted command, and its audit event, when the queue is unreachable', async () => {
    const { prisma, queue, audit, service } = stubAdmissibleRestart();
    (queue.add as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('queue connection refused'), { code: 'ECONNREFUSED' }),
    );

    const command = await service.restartTerminal(userId, deploymentId);

    // Admission was committed, so the request succeeds and the relay delivers.
    expect(command).toMatchObject({ id: commandId });
    expect(prisma.outboxMessage.updateMany).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'SUCCEEDED',
        action: 'DEPLOYMENT_COMMAND_RESTART_TERMINAL',
      }),
    );
  });

  it('records both provisioning commands before publishing either', async () => {
    const { tx, prisma, queue, service } = createHarness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
      id: 'account-1',
      userId,
      status: 'ACTIVE',
      brokerServer: {
        isDemo: true,
        name: 'Deriv-Demo',
        broker: { name: 'Deriv', status: 'ACTIVE' },
      },
    });
    (prisma.eaArtifact.findUnique as jest.Mock).mockResolvedValue({
      id: 'artifact-1',
      userId,
      status: 'READY',
      storageKey: 'users/x/artifacts/ea.ex5',
      sha256: 'a'.repeat(64),
      settings: null,
    });
    tx.deployment.create.mockResolvedValue({ id: deploymentId });
    (tx.deploymentCommand.create as jest.Mock)
      .mockResolvedValueOnce({ id: 'cmd-provision' })
      .mockResolvedValueOnce({ id: 'cmd-install' });
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('PROVISIONING'));

    await service.create(userId, {
      accountId: 'account-1',
      artifactId: 'artifact-1',
      symbol: 'EURUSD',
      timeframe: 'H1',
    } as CreateDeploymentInput);

    expect(tx.outboxMessage.create).toHaveBeenCalledTimes(2);
    expect(tx.outboxMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        jobName: 'provision',
        aggregateId: 'cmd-provision',
        payload: { commandId: 'cmd-provision', deploymentId, commandType: 'PROVISION' },
      }),
    });
    expect(tx.outboxMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        jobName: 'install_ea',
        aggregateId: 'cmd-install',
        payload: { commandId: 'cmd-install', deploymentId, commandType: 'INSTALL_EA' },
      }),
    });
    expect(queue.add).toHaveBeenCalledTimes(2);
  });
});

describe('What a client is told about a command', () => {
  const issuedAt = new Date('2026-12-21T10:00:00.000Z');
  const claimedAt = new Date('2026-12-21T10:00:02.000Z');
  const completedAt = new Date('2026-12-21T10:00:05.000Z');
  const correlationId = '55555555-5555-4555-8555-555555555555';

  // A row as the database stores it, carrying everything the agent and the
  // control plane need.
  const storedCommand = {
    id: commandId,
    deploymentId,
    terminalInstanceId,
    actorType: 'USER',
    actorUserId: userId,
    commandType: 'INSTALL_EA',
    status: 'SUCCEEDED',
    payload: {
      eaStorageKey: `users/${userId}/artifacts/66666666-6666-4666-8666-666666666666.ex5`,
      settingsStorageKey: `users/${userId}/artifacts/settings.set`,
    },
    payloadSchemaVersion: 1,
    idempotencyScope: `INSTALL_EA:${deploymentId}`,
    idempotencyKeyHash: `install-ea-${deploymentId}`,
    signature: 'a'.repeat(64),
    signatureAlgorithm: 'HMAC-SHA256',
    signingKeyId: 'key-1',
    nonce: 'nonce-1',
    controlPlaneEpoch: 7,
    safetyEpoch: 9,
    executionFence: 3,
    brokerEffectIntentDigest: 'b'.repeat(64),
    issuedAt,
    notBefore: null,
    expiresAt: new Date('2026-12-21T11:00:00.000Z'),
    claimOwnerId: 'agent-1',
    claimLeaseExpiresAt: new Date('2026-12-21T10:00:30.000Z'),
    claimedAt,
    executingAt: claimedAt,
    outcomeUnknownAt: null,
    completedAt,
    result: { connected: true, accountLogin: 12345678 },
    resultSafe: null,
    resultDigest: 'c'.repeat(64),
    errorMessage: null,
    attemptCount: 1,
    correlationId,
    version: 1,
    createdAt: issuedAt,
  };

  const clientView = {
    id: commandId,
    deploymentId,
    commandType: 'INSTALL_EA',
    status: 'SUCCEEDED',
    actorType: 'USER',
    issuedAt,
    notBefore: null,
    expiresAt: new Date('2026-12-21T11:00:00.000Z'),
    claimedAt,
    executingAt: claimedAt,
    outcomeUnknownAt: null,
    completedAt,
    createdAt: issuedAt,
    attemptCount: 1,
    errorMessage: null,
    correlationId,
  };

  it('leaves out what only the agent and the control plane need', async () => {
    const { tx, prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue(storedCommand);

    const command = await service.restartTerminal(userId, deploymentId);

    // Exact equality: anything else on the row would fail this.
    expect(command).toEqual(clientView);
    const serialized = JSON.stringify(command);
    for (const internal of [
      'payload',
      'StorageKey',
      'signature',
      'nonce',
      'idempotency',
      'claimOwner',
      'Epoch',
      'Fence',
      '"result"',
      'accountLogin',
    ]) {
      expect(serialized).not.toContain(internal);
    }
  });

  it('is the same for a command replayed under its Idempotency-Key', async () => {
    const { tx, prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue(storedCommand);

    const command = await service.restartTerminal(userId, deploymentId, 'retry-key');

    expect(command).toEqual(clientView);
    expect(tx.deploymentCommand.create).not.toHaveBeenCalled();
  });

  it('carries the explanation of a failure to the client', async () => {
    const { tx, prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    tx.deployment.findUnique.mockResolvedValue(currentEpochs());
    tx.deploymentCommand.create.mockResolvedValue({
      ...storedCommand,
      status: 'FAILED',
      errorMessage: 'Terminal did not provide a verified demo connection result',
    });

    const command = await service.restartTerminal(userId, deploymentId);

    expect(command).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Terminal did not provide a verified demo connection result',
    });
  });

  it('is used by the command list and the single-command lookup', async () => {
    const { prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    (prisma.deploymentCommand.findMany as jest.Mock).mockResolvedValue([storedCommand]);
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue(storedCommand);

    const listed = await service.getCommands(userId, deploymentId);
    const single = await service.getCommand(userId, deploymentId, commandId);

    expect(listed).toEqual([clientView]);
    expect(single).toEqual(clientView);
    expect(prisma.deploymentCommand.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deploymentId } }),
    );
  });

  it('still refuses a command that belongs to another deployment', async () => {
    const { prisma, service } = createHarness();
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue(ownedDeployment('STOPPED'));
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      ...storedCommand,
      deploymentId: '77777777-7777-4777-8777-777777777777',
    });

    await expect(service.getCommand(userId, deploymentId, commandId)).rejects.toThrow(
      'Command not found',
    );
  });
});

describe('Deployment creation input', () => {
  const valid = {
    accountId: '11111111-1111-4111-8111-111111111111',
    artifactId: '88888888-8888-4888-8888-888888888888',
  };

  it('accepts an account and an EA on their own', () => {
    expect(createDeploymentSchema.safeParse(valid).success).toBe(true);
  });

  it('refuses a risk policy reference, because none is applied at creation', () => {
    const parsed = createDeploymentSchema.safeParse({ ...valid, riskPolicyId: commandId });

    expect(parsed.success).toBe(false);
  });

  it('refuses limits, which belong to the policy created for the deployment afterwards', () => {
    expect(createDeploymentSchema.safeParse({ ...valid, maxDailyLoss: '500.00' }).success).toBe(
      false,
    );
    expect(createDeploymentSchema.safeParse({ ...valid, maxDrawdown: '15.00' }).success).toBe(
      false,
    );
  });
});

// A deployment is created from an account, an EA and, optionally, a version,
// each named by the client. One that belongs to another trader is answered
// exactly as one that does not exist.
describe('Deployment creation lookups', () => {
  const otherUserId = '55555555-5555-4555-8555-555555555555';
  const versionId = '66666666-6666-4666-8666-666666666666';
  const artifactId = '88888888-8888-4888-8888-888888888888';
  const input: CreateDeploymentInput = {
    accountId: userId,
    artifactId,
    versionId,
    symbol: 'EURUSD',
    timeframe: 'H1',
  };
  const account = {
    id: userId,
    userId,
    status: 'ACTIVE',
    brokerServer: {
      isDemo: true,
      name: 'Deriv-Demo',
      broker: { name: 'Deriv', status: 'ACTIVE' },
    },
  };
  const artifact = { id: artifactId, userId, status: 'READY', settings: {} };

  it('answers another trader account exactly as an absent one', async () => {
    const { prisma, service } = createHarness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
      ...account,
      userId: otherUserId,
    });
    const foreign = await refusal(() => service.create(userId, input));

    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);
    const absent = await refusal(() => service.create(userId, input));

    expect(foreign).toEqual(absent);
    expect(prisma.eaArtifact.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers another trader EA exactly as an absent one', async () => {
    const { prisma, service } = createHarness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(account);
    (prisma.eaArtifact.findUnique as jest.Mock).mockResolvedValue({
      ...artifact,
      userId: otherUserId,
    });
    const foreign = await refusal(() => service.create(userId, input));

    (prisma.eaArtifact.findUnique as jest.Mock).mockResolvedValue(null);
    const absent = await refusal(() => service.create(userId, input));

    expect(foreign).toEqual(absent);
    expect(prisma.eaVersion.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers a version of another EA exactly as an absent one', async () => {
    const { prisma, service } = createHarness();
    (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(account);
    (prisma.eaArtifact.findUnique as jest.Mock).mockResolvedValue(artifact);
    (prisma.eaVersion.findUnique as jest.Mock).mockResolvedValue({
      id: versionId,
      eaArtifactId: commandId,
    });
    const foreign = await refusal(() => service.create(userId, input));

    (prisma.eaVersion.findUnique as jest.Mock).mockResolvedValue(null);
    const absent = await refusal(() => service.create(userId, input));

    expect(foreign).toEqual(absent);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
