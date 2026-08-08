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
