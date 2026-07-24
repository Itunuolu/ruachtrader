import { spawnSync } from 'node:child_process';
import pg from 'pg';

const { Client } = pg;
const rawTestDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!rawTestDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required');
}

const testDatabaseUrl = new URL(rawTestDatabaseUrl);
const allowedHosts = new Set(['127.0.0.1', 'localhost', 'postgres']);
const databaseName = decodeURIComponent(testDatabaseUrl.pathname.slice(1));

if (
  testDatabaseUrl.protocol !== 'postgresql:' ||
  !allowedHosts.has(testDatabaseUrl.hostname) ||
  !/^[a-z][a-z0-9_]*_test$/u.test(databaseName)
) {
  throw new Error(
    'TEST_DATABASE_URL must target a local PostgreSQL database whose name ends in _test',
  );
}

const maintenanceUrl = new URL(testDatabaseUrl);
maintenanceUrl.pathname = '/postgres';
maintenanceUrl.search = '';

const client = new Client({ connectionString: maintenanceUrl.toString() });
await client.connect();

try {
  const result = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
  if (result.rowCount === 0) {
    await client.query(`CREATE DATABASE "${databaseName}"`);
  }
} finally {
  await client.end();
}

const npmCliPath = process.env.npm_execpath;
if (process.platform === 'win32' && !npmCliPath) {
  throw new Error('npm_execpath is required to launch npm safely on Windows');
}

const npmCommand = process.platform === 'win32' ? process.execPath : 'npm';
const npmArguments =
  process.platform === 'win32' ? [npmCliPath, 'run', 'migrate:deploy'] : ['run', 'migrate:deploy'];
const migration = spawnSync(npmCommand, npmArguments, {
  cwd: new URL('..', import.meta.url),
  env: { ...process.env, DATABASE_URL: testDatabaseUrl.toString() },
  stdio: 'inherit',
});

if (migration.error) {
  throw migration.error;
}
if (migration.status !== 0) {
  throw new Error(`Test database migration failed with exit code ${migration.status ?? 'unknown'}`);
}

process.stdout.write(
  `${JSON.stringify({
    body: 'test_database_ready',
    database: databaseName,
    severity_text: 'INFO',
    timestamp: new Date().toISOString(),
  })}\n`,
);
