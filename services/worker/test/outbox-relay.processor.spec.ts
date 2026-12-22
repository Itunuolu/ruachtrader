import { jest } from '@jest/globals';
import type { Queue } from 'bullmq';
import type { PrismaClient } from '@ruach/database';
import type { JsonLogger } from '@ruach/observability';
import { processOutbox } from '../src/outbox-relay.processor.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const RAW_ERROR_MARKER = 'RAW-QUEUE-ERROR-MARKER';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'outbox-1',
    eventType: 'DEPLOYMENT_COMMAND_CREATED',
    queueName: 'ruach-foundation-control',
    jobName: 'stop_ea',
    jobId: 'stop_ea-command-1',
    payload: { commandId: 'command-1', deploymentId: 'dep-1', commandType: 'STOP_EA' },
    jobOptions: { removeOnComplete: true, removeOnFail: false },
    status: 'PENDING',
    attempts: 0,
    ...overrides,
  };
}

function createHarness(rows: unknown[]) {
  const operation = () => jest.fn<(input: unknown) => Promise<unknown>>();
  const outbox = {
    findMany: operation().mockResolvedValue(rows),
    updateMany: operation().mockResolvedValue({ count: 1 }),
    update: operation().mockResolvedValue({}),
    deleteMany: operation().mockResolvedValue({ count: 0 }),
  };
  const commands = { findMany: operation().mockResolvedValue([]) };
  const artifacts = { findMany: operation().mockResolvedValue([]) };
  const prisma = {
    outboxMessage: outbox,
    deploymentCommand: commands,
    eaArtifact: artifacts,
  } as unknown as PrismaClient;
  const add = jest
    .fn<(name: string, data: unknown, options: unknown) => Promise<unknown>>()
    .mockResolvedValue('job-id');
  const getJob = jest.fn<(id: string) => Promise<unknown>>().mockResolvedValue(undefined);
  const queue = { add, getJob } as unknown as Queue;
  const logger = {
    info: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
    warn: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
    error: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
  };
  const control = { 'ruach-foundation-control': queue };
  return {
    prisma,
    outbox,
    commands,
    artifacts,
    add,
    getJob,
    logger,
    loggerSink: logger as unknown as JsonLogger,
    control,
  };
}

describe('outbox relay', () => {
  it('publishes a waiting record with its stored job id and marks it published', async () => {
    const { prisma, outbox, add, loggerSink, control } = createHarness([row()]);

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(result).toEqual({ considered: 1, published: 1, deferred: 0 });
    expect(add).toHaveBeenCalledWith(
      'stop_ea',
      { commandId: 'command-1', deploymentId: 'dep-1', commandType: 'STOP_EA' },
      { removeOnComplete: true, removeOnFail: false, jobId: 'stop_ea-command-1' },
    );
    expect(outbox.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'outbox-1', status: { in: ['PENDING', 'PUBLISHING'] } },
      data: { status: 'PUBLISHED', publishedAt: expect.any(Date) },
    });
  });

  it('only looks at records that are due', async () => {
    const { prisma, outbox, loggerSink, control } = createHarness([]);

    await processOutbox(prisma, control, loggerSink, NOW);

    expect(outbox.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { status: 'PENDING', availableAt: { lte: NOW } },
          { status: 'PUBLISHING', claimedAt: { lt: new Date(NOW.getTime() - 60_000) } },
        ],
      },
      orderBy: [{ availableAt: 'asc' }, { id: 'asc' }],
      take: 100,
    });
  });

  it('claims a record before publishing so two relays cannot both take it', async () => {
    const { prisma, outbox, add, loggerSink, control } = createHarness([row({ attempts: 3 })]);
    outbox.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(outbox.updateMany).toHaveBeenCalledWith({
      where: { id: 'outbox-1', status: 'PENDING', attempts: 3 },
      data: { status: 'PUBLISHING', attempts: { increment: 1 }, claimedAt: NOW },
    });
    expect(add).not.toHaveBeenCalled();
    expect(result).toEqual({ considered: 1, published: 0, deferred: 0 });
  });

  it('reclaims a record left publishing by a process that died mid-publish', async () => {
    const { prisma, outbox, add, loggerSink, control } = createHarness([
      row({ status: 'PUBLISHING' }),
    ]);

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(result.published).toBe(1);
    expect(add).toHaveBeenCalledTimes(1);
    expect(outbox.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'outbox-1',
          status: { in: ['PENDING', 'PUBLISHING'] },
        }),
      }),
    );
  });

  it('backs off after a failure and records a classification, never the raw error', async () => {
    const { prisma, outbox, add, logger, loggerSink, control } = createHarness([
      row({ attempts: 2 }),
    ]);
    add.mockRejectedValueOnce(Object.assign(new Error(RAW_ERROR_MARKER), { code: 'ECONNREFUSED' }));

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(result).toEqual({ considered: 1, published: 0, deferred: 1 });
    expect(outbox.update).toHaveBeenCalledWith({
      where: { id: 'outbox-1' },
      data: {
        status: 'PENDING',
        availableAt: new Date(NOW.getTime() + 4_000),
        lastErrorCode: 'QUEUE_ECONNREFUSED',
      },
    });
    expect(outbox.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'PUBLISHED' }) }),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'outbox_publish_deferred',
      expect.objectContaining({
        errorCode: 'QUEUE_ECONNREFUSED',
        queueName: 'ruach-foundation-control',
      }),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(RAW_ERROR_MARKER);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(RAW_ERROR_MARKER);
  });

  it('defers a record whose queue this process does not publish to', async () => {
    const { prisma, outbox, add, loggerSink } = createHarness([
      row({ queueName: 'ruach-unknown' }),
    ]);

    const result = await processOutbox(prisma, {}, loggerSink, NOW);

    expect(result.deferred).toBe(1);
    expect(add).not.toHaveBeenCalled();
    expect(outbox.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING', lastErrorCode: 'UNKNOWN_QUEUE' }),
      }),
    );
  });

  it('puts a published record back when its command is still CREATED, restoring a job the queue lost', async () => {
    const { prisma, outbox, commands, add, loggerSink, control } = createHarness([
      row({ status: 'PENDING' }),
    ]);
    commands.findMany.mockResolvedValue([{ id: 'command-1' }]);

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(commands.findMany).toHaveBeenCalledWith({
      where: { status: 'CREATED', createdAt: { lt: new Date(NOW.getTime() - 20_000) } },
      select: { id: true },
      take: 100,
    });
    expect(outbox.updateMany).toHaveBeenCalledWith({
      where: {
        status: 'PUBLISHED',
        aggregateType: 'DEPLOYMENT_COMMAND',
        aggregateId: { in: ['command-1'] },
      },
      data: { status: 'PENDING', availableAt: NOW },
    });
    expect(add).toHaveBeenCalledTimes(1);
    expect(result.published).toBe(1);
  });

  it('asks the queue to run a failed job again instead of re-adding an id it would ignore', async () => {
    const { prisma, add, getJob, loggerSink, control } = createHarness([row()]);
    const retry = jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined);
    getJob.mockResolvedValue({
      getState: jest.fn<() => Promise<unknown>>().mockResolvedValue('failed'),
      retry,
    });

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(retry).toHaveBeenCalledWith('failed', { resetAttemptsMade: true });
    expect(add).not.toHaveBeenCalled();
    expect(result.published).toBe(1);
  });

  it('re-adds under the stored id when the queue still holds a waiting job', async () => {
    const { prisma, add, getJob, loggerSink, control } = createHarness([row()]);
    const retry = jest.fn<() => Promise<unknown>>();
    getJob.mockResolvedValue({
      getState: jest.fn<() => Promise<unknown>>().mockResolvedValue('delayed'),
      retry,
    });

    const result = await processOutbox(prisma, control, loggerSink, NOW);

    expect(retry).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledTimes(1);
    expect(result.published).toBe(1);
  });

  it('puts a published scan request back while its artifact is still scanning', async () => {
    const { prisma, outbox, artifacts, add, loggerSink, control } = createHarness([]);
    artifacts.findMany.mockResolvedValue([
      { versions: [{ id: 'version-1' }, { id: 'version-2' }] },
    ]);

    await processOutbox(prisma, control, loggerSink, NOW);

    expect(artifacts.findMany).toHaveBeenCalledWith({
      where: { status: 'SCANNING', updatedAt: { lt: new Date(NOW.getTime() - 60_000) } },
      select: { versions: { select: { id: true } } },
      take: 100,
    });
    expect(outbox.updateMany).toHaveBeenCalledWith({
      where: {
        status: 'PUBLISHED',
        aggregateType: 'EA_VERSION',
        aggregateId: { in: ['version-1', 'version-2'] },
      },
      data: { status: 'PENDING', availableAt: NOW },
    });
    expect(add).not.toHaveBeenCalled();
  });

  it('leaves published records alone while no command is stranded', async () => {
    const { prisma, outbox, loggerSink, control } = createHarness([]);

    await processOutbox(prisma, control, loggerSink, NOW);

    expect(outbox.updateMany).not.toHaveBeenCalled();
  });

  it('removes only published records past retention', async () => {
    const { prisma, outbox, loggerSink, control } = createHarness([]);

    await processOutbox(prisma, control, loggerSink, NOW);

    const sevenDays = 7 * 24 * 60 * 60 * 1_000;
    expect(outbox.deleteMany).toHaveBeenCalledWith({
      where: { status: 'PUBLISHED', publishedAt: { lt: new Date(NOW.getTime() - sevenDays) } },
    });
  });
});
