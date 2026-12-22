import type { Queue } from 'bullmq';
import type { OutboxMessage, Prisma, PrismaClient } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { JsonLogger } from '@ruach/observability';

export const CONTROL_QUEUE_NAME = 'ruach-foundation-control';
export const EA_SCAN_QUEUE_NAME = 'ruach-ea-scan';

/**
 * The BullMQ options the relay republishes unchanged, kept JSON-shaped so the
 * row can store them. The job id lives on the record, not in these options.
 */
export type OutboxJobOptions = {
  readonly attempts?: number;
  readonly backoff?: { readonly type: 'exponential'; readonly delay: number };
  readonly removeOnComplete?: boolean;
  readonly removeOnFail?: boolean;
};

export interface OutboxJob {
  readonly queueName: string;
  readonly jobName: string;
  readonly jobId: string;
  readonly payload: Record<string, unknown>;
  readonly jobOptions: OutboxJobOptions;
}

export type OutboxRecord = OutboxJob & {
  readonly id: string;
  readonly eventType: string;
};

export type OutboxPublishResult =
  { readonly published: true } | { readonly published: false; readonly errorCode: string };

export type OutboxQueues = Readonly<Record<string, Queue | undefined>>;

/**
 * The outbox row for a freshly created deployment command. It carries
 * identifiers only; the consumer reloads the command from the database.
 */
export function commandOutboxData(
  commandId: string,
  deploymentId: string,
  commandType: string,
  jobOptions: OutboxJobOptions,
): Prisma.OutboxMessageUncheckedCreateInput {
  const jobName = commandType.toLowerCase();
  return {
    aggregateType: 'DEPLOYMENT_COMMAND',
    aggregateId: commandId,
    aggregateVersion: 1,
    eventType: 'DEPLOYMENT_COMMAND_CREATED',
    queueName: CONTROL_QUEUE_NAME,
    jobName,
    jobId: `${jobName}-${commandId}`,
    payload: { commandId, deploymentId, commandType },
    jobOptions,
  };
}

const SCAN_JOB_OPTIONS: OutboxJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
};

/**
 * The outbox row that requests the malware scan of a newly verified EA
 * version. The object key is the one the scan consumer reads; it is already
 * held on the version and is never logged from here.
 */
export function scanOutboxData(
  eaVersionId: string,
  storageKey: string,
  sha256: string,
): Prisma.OutboxMessageUncheckedCreateInput {
  return {
    aggregateType: 'EA_VERSION',
    aggregateId: eaVersionId,
    aggregateVersion: 1,
    eventType: 'EA_VERSION_SCAN_REQUESTED',
    queueName: EA_SCAN_QUEUE_NAME,
    jobName: 'scan',
    jobId: `scan-${eaVersionId}`,
    payload: { eaVersionId, storageKey, sha256 },
    jobOptions: SCAN_JOB_OPTIONS,
  };
}

/**
 * A short classification of a queue failure. A raw queue error can embed a
 * credential-bearing connection URL, so its message is never recorded.
 */
export function queueErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'QUEUE_UNKNOWN';
  const code = 'code' in error && typeof error.code === 'string' ? error.code : error.name;
  return `QUEUE_${code.toUpperCase()}`.replace(/[^A-Z0-9_]/g, '_').slice(0, 64);
}

/** Narrows a stored row to what publishing needs, casting the JSON columns to the shape this module writes. */
export function toOutboxRecord(row: OutboxMessage): OutboxRecord {
  return {
    id: row.id,
    eventType: row.eventType,
    queueName: row.queueName,
    jobName: row.jobName,
    jobId: row.jobId,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    jobOptions: (row.jobOptions ?? {}) as OutboxJobOptions,
  };
}

/**
 * Publishes straight after the committing transaction so delivery stays fast.
 * The record is already committed, so a queue outage here only delays the job:
 * the worker's outbox relay republishes from the row. Never throws.
 */
export async function publishOutboxRecord(
  prisma: PrismaClient,
  queues: OutboxQueues,
  record: OutboxRecord,
  logger: JsonLogger,
): Promise<OutboxPublishResult> {
  const queue = queues[record.queueName];
  const context = {
    outboxId: record.id,
    eventType: record.eventType,
    queueName: record.queueName,
  };
  if (!queue) {
    logger.warn('outbox_publish_deferred', { ...context, errorCode: 'UNKNOWN_QUEUE' });
    return { published: false, errorCode: 'UNKNOWN_QUEUE' };
  }
  try {
    await queue.add(record.jobName, record.payload, { ...record.jobOptions, jobId: record.jobId });
    await prisma.outboxMessage.updateMany({
      where: { id: record.id, status: { in: ['PENDING', 'PUBLISHING'] } },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
    });
    return { published: true };
  } catch (error) {
    const errorCode = queueErrorCode(error);
    logger.warn('outbox_publish_deferred', { ...context, errorCode });
    return { published: false, errorCode };
  }
}
