import { jest } from '@jest/globals';
import type {
  AuditChainVerification,
  AuditSink,
  PersistedAuditIntegrityFields,
} from '@ruach/audit';
import { computeAuditEventHash } from '@ruach/audit';
import type { PrismaClient } from '@ruach/database';
import type { JsonLogger } from '@ruach/observability';
import {
  AUDIT_VERIFY_INTERVAL_MS,
  processAuditVerification,
} from '../src/audit-verification.processor.js';

const KEY = Buffer.alloc(32, 7);
const FIRST_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_ID = '22222222-2222-4222-8222-222222222222';

function logged(previousEventHash: string | null, id: string): PersistedAuditIntegrityFields {
  const timestamp = new Date('2026-01-01T00:00:00.000Z');
  const fields = {
    id,
    occurredAt: timestamp,
    createdAt: timestamp,
    actorType: 'SYSTEM',
    actorUserId: null,
    actorMachineId: null,
    action: 'SECURITY_TEST',
    targetType: 'TEST',
    targetId: 'target-1',
    targetOwnerUserId: null,
    outcome: 'SUCCEEDED',
    reasonCode: null,
    correlationId: null,
    requestId: null,
    sourceIpPrefixOrHash: null,
    deviceId: null,
    authContextSafe: null,
    metadataSafe: { state: 'original' },
    previousEventHash,
    exportBatchId: null,
  };
  return { ...fields, eventHash: computeAuditEventHash(fields, KEY) };
}

function intactChain(): PersistedAuditIntegrityFields[] {
  const first = logged(null, FIRST_ID);
  return [first, logged(first.eventHash, SECOND_ID)];
}

function harness(log: PersistedAuditIntegrityFields[]) {
  const prisma = {
    auditEvent: {
      findMany: jest.fn<(input: unknown) => Promise<unknown>>().mockResolvedValue(log),
    },
  } as unknown as PrismaClient;
  const audit = {
    append: jest.fn<(input: unknown) => Promise<string>>().mockResolvedValue('audit-id'),
  };
  const logger = {
    info: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
    warn: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
    error: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
  };
  return {
    audit,
    logger,
    run: () =>
      processAuditVerification(
        prisma,
        audit as unknown as AuditSink,
        logger as unknown as JsonLogger,
        KEY,
      ),
  };
}

describe('scheduled audit verification', () => {
  it('checks the chain every ten minutes', () => {
    expect(AUDIT_VERIFY_INTERVAL_MS).toBe(10 * 60_000);
  });

  it('leaves an intact chain alone', async () => {
    const { audit, logger, run } = harness(intactChain());

    const result: AuditChainVerification = await run();

    expect(result).toEqual({ verified: 2, complete: true, broken: null });
    expect(logger.info).toHaveBeenCalledWith('audit_chain_verified', { verified: 2 });
    expect(logger.error).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it('makes an edited event loud in the service log and in the audit log', async () => {
    const log = intactChain();
    const edited = log[1];
    if (edited === undefined) throw new Error('the chain has a second event');
    log[1] = { ...edited, metadataSafe: { state: 'tampered' } };
    const { audit, logger, run } = harness(log);

    const result = await run();

    expect(result.broken).toEqual({ eventId: SECOND_ID, reason: 'EVENT_HASH_MISMATCH' });
    expect(logger.error).toHaveBeenCalledWith(
      'audit_chain_broken',
      expect.objectContaining({ eventId: SECOND_ID, reason: 'EVENT_HASH_MISMATCH' }),
    );
    expect(audit.append).toHaveBeenCalledWith({
      action: 'AUDIT_CHAIN_BROKEN',
      actorType: 'SYSTEM',
      targetType: 'AUDIT_EVENT',
      targetId: SECOND_ID,
      outcome: 'FAILED',
      reasonCode: 'EVENT_HASH_MISMATCH',
      metadataSafe: { verifiedBefore: 0 },
    });
  });

  it('never lets the integrity key into what it records', async () => {
    const log = intactChain();
    const first = log[0];
    if (first === undefined) throw new Error('the chain has a first event');
    log[0] = { ...first, metadataSafe: { state: 'tampered' } };
    const { audit, logger, run } = harness(log);

    await run();

    const recorded = JSON.stringify([audit.append.mock.calls, logger.error.mock.calls]);
    expect(recorded).not.toContain(KEY.toString('hex'));
    expect(recorded).not.toContain(KEY.toString('utf8'));
  });
});
