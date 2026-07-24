import assert from 'node:assert/strict';
import test from 'node:test';
import { DATABASE_SCHEMA_STATUS } from '../src/index.js';

test('database package contains no product schema in Milestone 1', () => {
  assert.equal(DATABASE_SCHEMA_STATUS, 'foundation-empty');
});
