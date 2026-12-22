import type { Queue } from 'bullmq';
import type { OutboxMessage, PrismaClient } from '@ruach/database';
import type { JsonLogger } from '@ruach/observability';

export const OUTBOX_RELAY_INTERVAL_MS = 2_000;

const RELAY_BATCH_SIZE = 100;
/** A row left PUBLISHING this long belongs to a process that died mid-publish. */
const STUCK_PUBLISHING_AFTER_MS = 60_000;
/**
 * A published command record whose command is still CREATED after this long
 * has lost its job in the queue: a queue restart without persistence, or an
 * eviction. Publishing again is harmless while the job still exists, because
 * BullMQ ignores a job id it already holds.
 */
const STRANDED_COMMAND_AFTER_MS = 20_000;
/** A published scan request whose artifact is still SCANNING after this long lost its job. */
const STRANDED_SCAN_AFTER_MS = 60_000;
const FIRST_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 300_000;
const PUBLISHED_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

export type OutboxQueues = Readonly<Record<string, Queue | undefined>>;

export type OutboxPublishResult =
  { readonly published: true } | { readonly published: false; readonly errorCode: string };

export interface OutboxRelayResult {
  readonly considered: number;
  readonly published: number;
  readonly deferred: number;
}

/**
 * A short classification of a queue failure. A raw queue error can embed a
 * credential-bearing connection URL, so its message is never recorded or
 * logged. Mirrors queueErrorCode in services/api/src/common/outbox.ts.
 */
export function queueErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'QUEUE_UNKNOWN';
  const code = 'code' in error && typeof error.code === 'string' ? error.code : error.name;
  return `QUEUE_${code.toUpperCase()}`.replace(/[^A-Z0-9_]/g, '_').slice(0, 64);
}

/**
 * Publishes one committed record and marks it published once the queue has
 * taken the job. Never throws: the record is the durable intent, and the
 * caller decides what a failure means for it.
 */
export async function publishOutboxRow(
  prisma: PrismaClient,
  queues: OutboxQueues,
  row: OutboxMessage,
  logger: JsonLogger,
): Promise<OutboxPublishResult> {
  const queue = queues[row.queueName];
  const context = { outboxId: row.id, eventType: row.eventType, queueName: row.queueName };
  if (!queue) {
    logger.warn('outbox_publish_deferred', { ...context, errorCode: 'UNKNOWN_QUEUE' });
    return { published: false, errorCode: 'UNKNOWN_QUEUE' };
  }
  try {
    // BullMQ silently ignores a job id it already holds, so re-adding would
    // leave a job the queue gave up on in its failed set for good. Such a job
    // is asked to run again, with its attempt budget restored.
    const existing = await queue.getJob(row.jobId);
    if (existing && (await existing.getState()) === 'failed') {
      await existing.retry('failed', { resetAttemptsMade: true });
    } else {
      await queue.add(row.jobName, row.payload, {
        ...(row.jobOptions as Record<string, unknown>),
        jobId: row.jobId,
      });
    }
    await prisma.outboxMessage.updateMany({
      where: { id: row.id, status: { in: ['PENDING', 'PUBLISHING'] } },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
    });
    return { published: true };
  } catch (error) {
    const errorCode = queueErrorCode(error);
    logger.warn('outbox_publish_deferred', { ...context, errorCode });
    return { published: false, errorCode };
  }
}

/**
 * Returns published records to PENDING when the thing they deliver never
 * happened: a command that never left CREATED, or a scan request whose
 * artifact is still SCANNING. Nothing else recovers a job the queue accepted
 * and then lost, and that is what keeps a containment command deliverable
 * after a queue outage. A scan gets a longer grace because it legitimately
 * takes longer than a dispatch.
 */
async function requeueStranded(prisma: PrismaClient, now: Date): Promise<void> {
  const strandedCommands = await prisma.deploymentCommand.findMany({
    where: {
      status: 'CREATED',
      createdAt: { lt: new Date(now.getTime() - STRANDED_COMMAND_AFTER_MS) },
    },
    select: { id: true },
    take: RELAY_BATCH_SIZE,
  });
  if (strandedCommands.length > 0) {
    await returnToPending(
      prisma,
      'DEPLOYMENT_COMMAND',
      strandedCommands.map((command) => command.id),
      now,
    );
  }

  const scanning = await prisma.eaArtifact.findMany({
    where: {
      status: 'SCANNING',
      updatedAt: { lt: new Date(now.getTime() - STRANDED_SCAN_AFTER_MS) },
    },
    select: { versions: { select: { id: true } } },
    take: RELAY_BATCH_SIZE,
  });
  const versionIds = scanning.flatMap((artifact) => artifact.versions.map((version) => version.id));
  if (versionIds.length > 0) {
    await returnToPending(prisma, 'EA_VERSION', versionIds, now);
  }
}

async function returnToPending(
  prisma: PrismaClient,
  aggregateType: 'DEPLOYMENT_COMMAND' | 'EA_VERSION',
  aggregateIds: readonly string[],
  now: Date,
): Promise<void> {
  await prisma.outboxMessage.updateMany({
    where: { status: 'PUBLISHED', aggregateType, aggregateId: { in: [...aggregateIds] } },
    data: { status: 'PENDING', availableAt: now },
  });
}

/**
 * Publishes the committed records that are still waiting: rows whose immediate
 * publish failed, rows left PUBLISHING by a process that died between the
 * queue accepting the job and the record being marked, and published records
 * whose command never left CREATED or whose scan request never completed.
 * Delivery is
 * at-least-once, so every consumer must tolerate a repeated job; the stored
 * job id also lets BullMQ collapse a repeat while the first job still exists.
 */
export async function processOutbox(
  prisma: PrismaClient,
  queues: OutboxQueues,
  logger: JsonLogger,
  now: Date = new Date(),
): Promise<OutboxRelayResult> {
  await requeueStranded(prisma, now);
  let published = 0;
  let deferred = 0;
  const waiting = await prisma.outboxMessage.findMany({
    where: {
      OR: [
        { status: 'PENDING', availableAt: { lte: now } },
        {
          status: 'PUBLISHING',
          claimedAt: { lt: new Date(now.getTime() - STUCK_PUBLISHING_AFTER_MS) },
        },
      ],
    },
    orderBy: [{ availableAt: 'asc' }, { id: 'asc' }],
    take: RELAY_BATCH_SIZE,
  });
  for (const row of waiting) {
    // Compare-and-set on the observed status and attempt count, so two relay
    // instances cannot both take the same record.
    const claimed = await prisma.outboxMessage.updateMany({
      where: { id: row.id, status: row.status, attempts: row.attempts },
      data: { status: 'PUBLISHING', attempts: { increment: 1 }, claimedAt: now },
    });
    if (claimed.count !== 1) continue;

    const outcome = await publishOutboxRow(prisma, queues, row, logger);
    if (outcome.published) {
      published++;
      continue;
    }

    deferred++;
    const backoffMs = Math.min(MAX_BACKOFF_MS, FIRST_BACKOFF_MS * 2 ** Math.min(row.attempts, 8));
    await prisma.outboxMessage.update({
      where: { id: row.id },
      data: {
        status: 'PENDING',
        availableAt: new Date(now.getTime() + backoffMs),
        lastErrorCode: outcome.errorCode,
      },
    });
  }

  // A published record has done its job. It is kept for a week of diagnosis
  // and then removed; waiting records are never removed.
  await prisma.outboxMessage.deleteMany({
    where: {
      status: 'PUBLISHED',
      publishedAt: { lt: new Date(now.getTime() - PUBLISHED_RETENTION_MS) },
    },
  });

  const result: OutboxRelayResult = { considered: waiting.length, published, deferred };
  if (result.considered > 0) {
    logger.info('outbox_relay_complete', { ...result });
  }
  return result;
}
