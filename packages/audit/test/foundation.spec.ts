import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import {
  PrismaAuditSink,
  AUDIT_IMPLEMENTATION_STATUS,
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
