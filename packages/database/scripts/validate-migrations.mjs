import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const migrationsDir = join(import.meta.dirname, '..', 'prisma', 'migrations');
const lockFile = join(migrationsDir, 'migration_lock.toml');

if (!existsSync(lockFile)) {
  console.error('migration_lock.toml not found');
  process.exit(1);
}

const lockContent = readFileSync(lockFile, 'utf8');
if (!lockContent.includes('provider = "postgresql"')) {
  console.error('migration_lock.toml does not specify postgresql provider');
  process.exit(1);
}

const entries = readdirSync(migrationsDir, { withFileTypes: true });
const migrations = entries.filter(
  (e) => e.isDirectory() && e.name !== 'node_modules' && /^\d{14}_/.test(e.name),
);

if (migrations.length === 0) {
  console.error('No migration directories found in', migrationsDir);
  process.exit(1);
}

for (const migration of migrations) {
  const sqlFile = join(migrationsDir, migration.name, 'migration.sql');
  if (!existsSync(sqlFile)) {
    console.error(`Migration ${migration.name} is missing migration.sql`);
    process.exit(1);
  }
  const sql = readFileSync(sqlFile, 'utf8').trim();
  if (sql.length === 0) {
    console.error(`Migration ${migration.name} has an empty migration.sql`);
    process.exit(1);
  }
}

console.log(`${migrations.length} migration(s) validated successfully`);
