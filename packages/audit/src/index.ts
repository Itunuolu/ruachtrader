import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Prisma, PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };

export interface AuditEventDraft {
  readonly action: string;
  readonly actorType: 'USER' | 'MACHINE' | 'SYSTEM';
  readonly actorUserId?: string;
  readonly actorMachineId?: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly targetOwnerUserId?: string;
  readonly outcome: 'ACCEPTED' | 'REJECTED' | 'SUCCEEDED' | 'FAILED';
  readonly reasonCode?: string;
  readonly correlationId?: string;
  readonly requestId?: string;
  readonly sourceIpPrefixOrHash?: string;
  readonly deviceId?: string;
  readonly authContextSafe?: Record<string, unknown>;
  readonly metadataSafe?: Record<string, unknown>;
}

export interface AuditSink {
  append(event: AuditEventDraft, transaction?: Prisma.TransactionClient): Promise<string>;
}

export interface PersistedAuditIntegrityFields {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorType: string;
  readonly actorUserId: string | null;
  readonly actorMachineId: string | null;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly targetOwnerUserId: string | null;
  readonly outcome: string;
  readonly reasonCode: string | null;
  readonly correlationId: string | null;
  readonly requestId: string | null;
  readonly sourceIpPrefixOrHash: string | null;
  readonly deviceId: string | null;
  readonly authContextSafe: unknown;
  readonly metadataSafe: unknown;
  readonly previousEventHash: string | null;
  readonly exportBatchId: string | null;
  readonly createdAt: Date;
  readonly eventHash: string;
}

function normalizeJson(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Audit metadata must contain finite numbers');
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeJson);
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      output[key] = normalizeJson((value as Record<string, unknown>)[key]);
    }
    return output;
  }
  throw new Error('Audit metadata must be JSON-compatible');
}

function canonicalAuditPayload(event: Omit<PersistedAuditIntegrityFields, 'eventHash'>): string {
  return JSON.stringify(
    normalizeJson({
      id: event.id,
      occurredAt: event.occurredAt,
      actorType: event.actorType,
      actorUserId: event.actorUserId,
      actorMachineId: event.actorMachineId,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      targetOwnerUserId: event.targetOwnerUserId,
      outcome: event.outcome,
      reasonCode: event.reasonCode,
      correlationId: event.correlationId,
      requestId: event.requestId,
      sourceIpPrefixOrHash: event.sourceIpPrefixOrHash,
      deviceId: event.deviceId,
      authContextSafe: event.authContextSafe,
      metadataSafe: event.metadataSafe,
      previousEventHash: event.previousEventHash,
      exportBatchId: event.exportBatchId,
      createdAt: event.createdAt,
    }),
  );
}

function loadIntegrityKey(source: Record<string, string | undefined> = process.env): Buffer {
  const key = source['AUDIT_INTEGRITY_KEY'];
  if (!key || Buffer.byteLength(key, 'utf8') < 32) {
    throw new Error('AUDIT_INTEGRITY_KEY must contain at least 32 UTF-8 bytes');
  }
  return Buffer.from(key, 'utf8');
}

export function computeAuditEventHash(
  event: Omit<PersistedAuditIntegrityFields, 'eventHash'>,
  integrityKey: Buffer,
): string {
  if (integrityKey.length < 32) throw new Error('Audit integrity key must be at least 32 bytes');
  return createHmac('sha256', integrityKey)
    .update(canonicalAuditPayload(event), 'utf8')
    .digest('hex');
}

export function verifyAuditEventHash(
  event: PersistedAuditIntegrityFields,
  integrityKey: Buffer,
): boolean {
  const expected = Buffer.from(
    computeAuditEventHash(
      {
        id: event.id,
        occurredAt: event.occurredAt,
        actorType: event.actorType,
        actorUserId: event.actorUserId,
        actorMachineId: event.actorMachineId,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        targetOwnerUserId: event.targetOwnerUserId,
        outcome: event.outcome,
        reasonCode: event.reasonCode,
        correlationId: event.correlationId,
        requestId: event.requestId,
        sourceIpPrefixOrHash: event.sourceIpPrefixOrHash,
        deviceId: event.deviceId,
        authContextSafe: event.authContextSafe,
        metadataSafe: event.metadataSafe,
        previousEventHash: event.previousEventHash,
        exportBatchId: event.exportBatchId,
        createdAt: event.createdAt,
      },
      integrityKey,
    ),
    'hex',
  );
  const actual = Buffer.from(event.eventHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export type AuditChainBreakReason =
  'EVENT_HASH_MISMATCH' | 'CHAIN_LINK_MISMATCH' | 'CHAIN_FORK' | 'MULTIPLE_GENESIS';

export interface AuditChainVerification {
  /** Events that checked out before the chain ended or broke. */
  readonly verified: number;
  /** False when the check stopped at maxEvents before reaching the end. */
  readonly complete: boolean;
  /** The first event that does not fit the chain, if any. */
  readonly broken: {
    readonly eventId: string;
    readonly reason: AuditChainBreakReason;
  } | null;
}

interface AuditChainOptions {
  readonly pageSize?: number;
  readonly maxEvents?: number;
}

/**
 * Reads events logged after `after`, in time order, without cutting a group
 * that shares a timestamp: its members may continue on the next page.
 */
async function fetchCompleteTimestampPage(
  prisma: Pick<PrismaClient, 'auditEvent'>,
  after: { readonly occurredAt: Date; readonly createdAt: Date } | undefined,
  pageSize: number,
): Promise<{ events: PersistedAuditIntegrityFields[]; exhausted: boolean }> {
  let take = pageSize;
  for (;;) {
    const rows = await prisma.auditEvent.findMany({
      where:
        after === undefined
          ? {}
          : {
              OR: [
                { occurredAt: { gt: after.occurredAt } },
                { occurredAt: after.occurredAt, createdAt: { gt: after.createdAt } },
              ],
            },
      orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
    if (rows.length < take) return { events: rows, exhausted: true };
    const last = rows[rows.length - 1];
    if (last === undefined) return { events: [], exhausted: true };
    const boundary = rows.findIndex(
      (row) =>
        row.occurredAt.getTime() === last.occurredAt.getTime() &&
        row.createdAt.getTime() === last.createdAt.getTime(),
    );
    if (boundary > 0) return { events: rows.slice(0, boundary), exhausted: false };
    // One burst fills the whole page. Widen the page until that burst ends.
    take *= 2;
  }
}

/**
 * Checks that the audit log is one intact chain.
 *
 * Every event's hash is verified with the integrity key, exactly one event
 * starts the chain, every other event links to an event logged no later than
 * itself, and no two events link to the same predecessor. Together those rule
 * out a removed event, an edited one, an inserted one, and a fork.
 *
 * The links are checked structurally, not by comparing time-ordered
 * neighbours: two events can be logged in the same millisecond and nothing in
 * a row says which came first, so comparing neighbours would report an intact
 * chain as broken.
 *
 * Costs one HMAC per event and a hash set that grows with the number of
 * events checked.
 */
export async function verifyAuditChain(
  prisma: Pick<PrismaClient, 'auditEvent'>,
  integrityKey: Buffer,
  options: AuditChainOptions = {},
): Promise<AuditChainVerification> {
  if (integrityKey.length < 32) throw new Error('Audit integrity key must be at least 32 bytes');
  const pageSize = options.pageSize ?? 1_000;
  const maxEvents = options.maxEvents ?? 100_000;

  const seen = new Set<string>();
  const linked = new Set<string>();
  let genesis = false;
  let verified = 0;
  let broken: AuditChainVerification['broken'] = null;

  let after: { readonly occurredAt: Date; readonly createdAt: Date } | undefined;
  let exhausted = false;
  while (broken === null && !exhausted && verified < maxEvents) {
    const page = await fetchCompleteTimestampPage(prisma, after, pageSize);
    exhausted = page.exhausted;
    if (page.events.length === 0) break;

    for (const event of page.events) {
      if (!verifyAuditEventHash(event, integrityKey)) {
        broken = { eventId: event.id, reason: 'EVENT_HASH_MISMATCH' };
        break;
      }
      seen.add(event.eventHash);
    }
    if (broken === null) {
      for (const event of page.events) {
        const previous = event.previousEventHash;
        if (previous === null) {
          if (genesis) {
            broken = { eventId: event.id, reason: 'MULTIPLE_GENESIS' };
            break;
          }
          genesis = true;
        } else if (!seen.has(previous)) {
          broken = { eventId: event.id, reason: 'CHAIN_LINK_MISMATCH' };
          break;
        } else if (linked.has(previous)) {
          broken = { eventId: event.id, reason: 'CHAIN_FORK' };
          break;
        } else {
          linked.add(previous);
        }
      }
    }
    if (broken !== null) break;

    verified += page.events.length;
    const last = page.events[page.events.length - 1];
    if (last === undefined) break;
    after = { occurredAt: last.occurredAt, createdAt: last.createdAt };
  }

  return { verified, complete: broken === null && exhausted, broken };
}

export class PrismaAuditSink implements AuditSink {
  private readonly integrityKey: Buffer;

  public constructor(
    private readonly prisma: PrismaClient,
    integrityKey?: Buffer,
  ) {
    this.integrityKey = integrityKey ?? loadIntegrityKey();
    if (this.integrityKey.length < 32) {
      throw new Error('Audit integrity key must be at least 32 bytes');
    }
  }

  public async append(
    event: AuditEventDraft,
    transaction?: Prisma.TransactionClient,
  ): Promise<string> {
    if (transaction) return this.appendWithinTransaction(event, transaction);
    return this.prisma.$transaction((client) => this.appendWithinTransaction(event, client));
  }

  private async appendWithinTransaction(
    event: AuditEventDraft,
    transaction: Prisma.TransactionClient,
  ): Promise<string> {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(1381322545)`;
    const previous = await transaction.auditEvent.findFirst({
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: { eventHash: true },
    });
    const timestamp = new Date();
    const integrityFields: Omit<PersistedAuditIntegrityFields, 'eventHash'> = {
      id: randomUUID(),
      occurredAt: timestamp,
      actorType: event.actorType,
      actorUserId: event.actorUserId ?? null,
      actorMachineId: event.actorMachineId ?? null,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      targetOwnerUserId: event.targetOwnerUserId ?? null,
      outcome: event.outcome,
      reasonCode: event.reasonCode ?? null,
      correlationId: event.correlationId ?? null,
      requestId: event.requestId ?? null,
      sourceIpPrefixOrHash: event.sourceIpPrefixOrHash ?? null,
      deviceId: event.deviceId ?? null,
      authContextSafe: event.authContextSafe ?? null,
      metadataSafe: event.metadataSafe ?? null,
      previousEventHash: previous?.eventHash ?? null,
      exportBatchId: null,
      createdAt: timestamp,
    };
    const created = await transaction.auditEvent.create({
      data: {
        ...integrityFields,
        eventHash: computeAuditEventHash(integrityFields, this.integrityKey),
      } as Parameters<typeof transaction.auditEvent.create>[0]['data'],
    });
    return created.id;
  }
}

export const AUDIT_IMPLEMENTATION_STATUS = 'hmac-chain-append-only' as const;
