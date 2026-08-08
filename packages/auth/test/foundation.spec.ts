import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword, generateToken, hashToken } from '../src/index.js';

test('hashPassword produces argon2id hash', async () => {
  const hash = await hashPassword('TestPassword123!');
  assert.ok(hash.startsWith('$argon2'));
});

test('verifyPassword accepts correct password', async () => {
  const hash = await hashPassword('correct');
  assert.ok(await verifyPassword('correct', hash));
});

test('verifyPassword rejects wrong password', async () => {
  const hash = await hashPassword('correct');
  assert.ok(!(await verifyPassword('wrong', hash)));
});

test('generateToken produces correct length hex', () => {
  const token = generateToken(48);
  assert.equal(token.length, 96);
  assert.match(token, /^[0-9a-f]{96}$/);
});

test('generateToken defaults to 48 bytes', () => {
  const token = generateToken();
  assert.equal(token.length, 96);
});

test('hashToken produces deterministic SHA-256', () => {
  const token = 'test-token-value';
  const h1 = hashToken(token);
  const h2 = hashToken(token);
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});
