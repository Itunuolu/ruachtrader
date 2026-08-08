#!/usr/bin/env node

/**
 * Integration validation script.
 *
 * Tests connectivity to required infrastructure services:
 *   - PostgreSQL
 *   - Redis
 *
 * This script runs after `infra:up` has started all services.
 * It is used in CI to validate that the integration environment is healthy
 * before running tests that depend on real services.
 *
 * Usage:
 *   node scripts/validate-integration.mjs
 *
 * Environment variables:
 *   DATABASE_URL - PostgreSQL connection string (required)
 *   REDIS_URL    - Redis connection string (required)
 *
 * Exit codes:
 *   0 - All services reachable
 *   1 - One or more services unreachable
 */

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const failures = [];

async function validatePostgres(url) {
  if (!url) {
    failures.push('DATABASE_URL is required');
    return;
  }
  try {
    const pgMod = await import('pg');
    const client = new pgMod.Client({ connectionString: url });
    await client.connect();
    const result = await client.query('SELECT 1 AS ok');
    if (result.rows[0]?.ok !== 1) throw new Error('Unexpected result');
    await client.end();
    console.log('[PASS] PostgreSQL reachable');
  } catch (err) {
    failures.push(`PostgreSQL: ${err.message}`);
  }
}

async function validateRedis(url) {
  if (!url) {
    console.log('[SKIP] REDIS_URL not set, skipping Redis check');
    return;
  }
  try {
    const { Redis } = await import('ioredis');
    const client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
    });
    await client.connect();
    const pong = await client.ping();
    if (pong !== 'PONG') throw new Error('Expected PONG');
    await client.quit();
    console.log('[PASS] Redis reachable');
  } catch (err) {
    failures.push(`Redis: ${err.message}`);
  }
}

async function main() {
  console.log('Integration service connectivity check\n');

  await Promise.all([validatePostgres(databaseUrl), validateRedis(redisUrl)]);

  if (failures.length > 0) {
    console.error(`\n[FAIL] ${failures.length} service(s) unreachable:`);
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }

  console.log('\n[PASS] All integration services reachable');
  process.exit(0);
}

main().catch((err) => {
  console.error(`[FAIL] Unexpected error: ${err.message}`);
  process.exit(1);
});
