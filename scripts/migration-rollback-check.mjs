#!/usr/bin/env node

/**
 * Migration rollback check.
 *
 * Validates that every Prisma migration directory:
 *   1. Has a non-empty migration.sql
 *   2. Has an associated migration_lock.toml with postgresql provider
 *   3. Has a rollback.sql if the migration is marked as rollback-required
 *
 * Prisma does not natively support rollback migrations. When a migration
 * contains destructive operations (DROP, ALTER that lose data), the team
 * must provide a rollback.sql that reverses the changes.
 *
 * Usage:
 *   node scripts/migration-rollback-check.mjs
 *
 * Exit codes:
 *   0 - All migrations valid
 *   1 - Validation failure
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const migrationsDir = join(
  import.meta.dirname,
  '..',
  'packages',
  'database',
  'prisma',
  'migrations',
);
const lockFile = join(migrationsDir, 'migration_lock.toml');

let hasError = false;

function error(message) {
  console.error(`[FAIL] ${message}`);
  hasError = true;
}

// 1. Validate lockfile exists and specifies postgresql
if (!existsSync(lockFile)) {
  error(`migration_lock.toml not found at ${lockFile}`);
} else {
  const lockContent = readFileSync(lockFile, 'utf8');
  if (!lockContent.includes('provider = "postgresql"')) {
    error('migration_lock.toml does not specify postgresql provider');
  } else {
    console.log('[PASS] migration_lock.toml is valid');
  }
}

// 2. Validate each migration directory
const entries = readdirSync(migrationsDir, { withFileTypes: true });
const migrations = entries.filter(
  (e) => e.isDirectory() && e.name !== 'node_modules' && /^\d{14}_/.test(e.name),
);

if (migrations.length === 0) {
  error(`No migration directories found in ${migrationsDir}`);
  process.exit(hasError ? 1 : 0);
}

for (const migration of migrations) {
  const migrationPath = join(migrationsDir, migration.name);
  const sqlFile = join(migrationPath, 'migration.sql');
  const rollbackFile = join(migrationPath, 'rollback.sql');

  // Check migration.sql
  if (!existsSync(sqlFile)) {
    error(`${migration.name}: missing migration.sql`);
    continue;
  }

  const sql = readFileSync(sqlFile, 'utf8').trim();
  if (sql.length === 0) {
    error(`${migration.name}: migration.sql is empty`);
    continue;
  }

  // Detect destructive operations
  const destructivePatterns = [
    /\bDROP\s+(TABLE|COLUMN|SCHEMA|VIEW|INDEX|FUNCTION|PROCEDURE|TRIGGER|EXTENSION)\b/i,
    /\bALTER\s+TABLE.*\bDROP\b/i,
    /\bALTER\s+COLUMN.*\bDROP\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bTRUNCATE\b/i,
  ];
  const isDestructive = destructivePatterns.some((p) => p.test(sql));

  if (isDestructive) {
    if (!existsSync(rollbackFile)) {
      error(
        `${migration.name}: contains destructive operations but has no rollback.sql. ` +
          'Create a rollback.sql that reverses this migration.',
      );
    } else {
      const rollbackSql = readFileSync(rollbackFile, 'utf8').trim();
      if (rollbackSql.length === 0) {
        error(`${migration.name}: rollback.sql is empty`);
      } else {
        console.log(`[PASS] ${migration.name}: destructive change with rollback.sql`);
      }
    }
  } else {
    console.log(`[PASS] ${migration.name}: non-destructive change`);
  }
}

if (hasError) {
  console.error('\nMigration rollback validation failed');
  process.exit(1);
}

console.log(`\nAll ${migrations.length} migration(s) validated successfully`);
process.exit(0);
