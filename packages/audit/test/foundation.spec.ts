import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import {
  PrismaAuditSink,
  AUDIT_IMPLEMENTATION_STATUS,
  computeAuditEventHash,
  verifyAuditChain,
  verifyAuditEventHash,
  type PersistedAuditIntegrityFields,
} from '../src/index.js';

const key = Buffer.alloc(32, 9);

test('audit package uses an authenticated append-only hash chain', () => {
  assert.equal(AUDIT_IMPLEMENTATION_STATUS, 'hmac-chain-append-only');
});

test('PrismaAuditSink derives the previous hash under a transaction lock', async () => {
  let created: PersistedAuditIntegrityFields | undefined;
  const transaction = {
    $executeRaw: async () => 1,
    auditEvent: {
      findFirst: async () => ({ eventHash: 'a'.repeat(64) }),
      create: async (input: { data: PersistedAuditIntegrityFields }) => {
        created = input.data;
        return { id: input.data.id };
      },
    },
  };
  const prisma = {
    $transaction: async (callback: (client: typeof transaction) => Promise<string>) =>
      callback(transaction),
  } as unknown as PrismaClient;

  const id = await new PrismaAuditSink(prisma, key).append({
    action: 'SECURITY_TEST',
    actorType: 'SYSTEM',
    targetType: 'TEST',
    targetId: 'target-1',
    outcome: 'SUCCEEDED',
    metadataSafe: { nested: { z: 1, a: 2 } },
  });

  assert.equal(id, created?.id);
  assert.equal(created?.previousEventHash, 'a'.repeat(64));
  assert.ok(created && verifyAuditEventHash(created, key));
});

test('tampering with safe metadata invalidates the authenticated event hash', async () => {
  let created: PersistedAuditIntegrityFields | undefined;
  const transaction = {
    $executeRaw: async () => 1,
    auditEvent: {
      findFirst: async () => null,
      create: async (input: { data: PersistedAuditIntegrityFields }) => {
        created = input.data;
        return { id: input.data.id };
      },
    },
  };
  const prisma = {
    $transaction: async (callback: (client: typeof transaction) => Promise<string>) =>
      callback(transaction),
  } as unknown as PrismaClient;
  await new PrismaAuditSink(prisma, key).append({
    action: 'SECURITY_TEST',
    actorType: 'SYSTEM',
    targetType: 'TEST',
    targetId: 'target-1',
    outcome: 'FAILED',
    reasonCode: 'EXPECTED_TEST_FAILURE',
    metadataSafe: { state: 'original' },
  });

  assert.ok(created);
  assert.equal(verifyAuditEventHash(created, key), true);
  assert.equal(
    verifyAuditEventHash({ ...created, metadataSafe: { state: 'tampered' } }, key),
    false,
  );
});

test('PrismaAuditSink fails closed without a sufficiently strong integrity key', () => {
  assert.throws(
    () => new PrismaAuditSink({} as PrismaClient, Buffer.from('short')),
    /at least 32 bytes/u,
  );
});

function loggedAt(
  log: PersistedAuditIntegrityFields[],
  timestamp: Date,
  previousEventHash: string | null,
  id: string,
): PersistedAuditIntegrityFields {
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
  const event = { ...fields, eventHash: computeAuditEventHash(fields, key) };
  log.push(event);
  return event;
}

/** Reads a log the way the database would: after a timestamp, in time order, a page at a time. */
function readerOf(log: PersistedAuditIntegrityFields[]): Pick<PrismaClient, 'auditEvent'> {
  return {
    auditEvent: {
      findMany: async (args: {
        where?: { OR?: Array<Record<string, unknown>> };
        take?: number;
      }) => {
        const equalTime = args.where?.OR?.[1];
        const after =
          equalTime === undefined
            ? undefined
            : {
                occurredAt: equalTime['occurredAt'] as Date,
                createdAt: (equalTime['createdAt'] as { gt: Date }).gt,
              };
        return log
          .filter(
            (event) =>
              after === undefined ||
              event.occurredAt > after.occurredAt ||
              (event.occurredAt.getTime() === after.occurredAt.getTime() &&
                event.createdAt > after.createdAt),
          )
          .sort(
            (left, right) =>
              left.occurredAt.getTime() - right.occurredAt.getTime() ||
              left.createdAt.getTime() - right.createdAt.getTime() ||
              left.id.localeCompare(right.id),
          )
          .slice(0, args.take);
      },
    },
  } as unknown as Pick<PrismaClient, 'auditEvent'>;
}

const t0 = new Date('2026-01-01T00:00:00.000Z');
const t1 = new Date('2026-01-01T00:00:01.000Z');
const t2 = new Date('2026-01-01T00:00:02.000Z');

/** Rewrites the event at `index` and returns its new unwrapped fields. The stored hash is left alone. */
function replaceAt(
  log: PersistedAuditIntegrityFields[],
  index: number,
  change: Partial<PersistedAuditIntegrityFields>,
): Omit<PersistedAuditIntegrityFields, 'eventHash'> {
  const current = log[index];
  assert.ok(current, `no event at index ${index}`);
  const { eventHash: storedHash, ...fields } = current;
  const edited = { ...fields, ...change };
  log[index] = { ...edited, eventHash: storedHash };
  return edited;
}

function intactChain(): PersistedAuditIntegrityFields[] {
  const log: PersistedAuditIntegrityFields[] = [];
  const first = loggedAt(log, t0, null, '00000000-0000-4000-8000-000000000001');
  const second = loggedAt(log, t1, first.eventHash, '00000000-0000-4000-8000-000000000002');
  loggedAt(log, t2, second.eventHash, '00000000-0000-4000-8000-000000000003');
  return log;
}

test('verifyAuditChain accepts an intact chain across pages', async () => {
  const result = await verifyAuditChain(readerOf(intactChain()), key, { pageSize: 2 });

  assert.deepEqual(result, { verified: 3, complete: true, broken: null });
});

test('verifyAuditChain accepts events logged in the same millisecond in any id order', async () => {
  const log: PersistedAuditIntegrityFields[] = [];
  // The ids sort opposite to the order the events were logged in.
  const first = loggedAt(log, t0, null, '00000000-0000-4000-8000-000000000003');
  const second = loggedAt(log, t0, first.eventHash, '00000000-0000-4000-8000-000000000002');
  loggedAt(log, t0, second.eventHash, '00000000-0000-4000-8000-000000000001');

  const result = await verifyAuditChain(readerOf(log), key, { pageSize: 1 });

  assert.deepEqual(result, { verified: 3, complete: true, broken: null });
});

test('verifyAuditChain reports an edited event', async () => {
  const log = intactChain();
  replaceAt(log, 1, { metadataSafe: { state: 'tampered' } });

  const result = await verifyAuditChain(readerOf(log), key);

  assert.deepEqual(result.broken, {
    eventId: '00000000-0000-4000-8000-000000000002',
    reason: 'EVENT_HASH_MISMATCH',
  });
  assert.equal(result.complete, false);
});

test('verifyAuditChain reports a removed event', async () => {
  const log = intactChain();
  log.splice(1, 1);

  const result = await verifyAuditChain(readerOf(log), key);

  assert.deepEqual(result.broken, {
    eventId: '00000000-0000-4000-8000-000000000003',
    reason: 'CHAIN_LINK_MISMATCH',
  });
});

test('verifyAuditChain reports a fork', async () => {
  const log: PersistedAuditIntegrityFields[] = [];
  const first = loggedAt(log, t0, null, '00000000-0000-4000-8000-000000000001');
  loggedAt(log, t1, first.eventHash, '00000000-0000-4000-8000-000000000002');
  loggedAt(log, t2, first.eventHash, '00000000-0000-4000-8000-000000000003');

  const result = await verifyAuditChain(readerOf(log), key);

  assert.deepEqual(result.broken, {
    eventId: '00000000-0000-4000-8000-000000000003',
    reason: 'CHAIN_FORK',
  });
});

test('verifyAuditChain reports a second first event', async () => {
  const log = intactChain();
  const edited = replaceAt(log, 2, { previousEventHash: null });
  // Re-signed, as an attacker holding the key would have to do to pass the hash check.
  log[2] = { ...edited, eventHash: computeAuditEventHash(edited, key) };

  const result = await verifyAuditChain(readerOf(log), key);

  assert.deepEqual(result.broken, {
    eventId: '00000000-0000-4000-8000-000000000003',
    reason: 'MULTIPLE_GENESIS',
  });
});

test('verifyAuditChain says so when it stopped before the end', async () => {
  const result = await verifyAuditChain(readerOf(intactChain()), key, {
    pageSize: 1,
    maxEvents: 2,
  });

  assert.deepEqual(result, { verified: 2, complete: false, broken: null });
});

test('verifyAuditChain refuses a weak integrity key', async () => {
  await assert.rejects(verifyAuditChain(readerOf([]), Buffer.from('short')), /at least 32 bytes/u);
});
