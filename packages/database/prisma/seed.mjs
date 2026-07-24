const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required for the seed command');
}

const parsed = new URL(databaseUrl);
const localHosts = new Set(['127.0.0.1', 'localhost', 'postgres']);

if (parsed.protocol !== 'postgresql:' || !localHosts.has(parsed.hostname)) {
  throw new Error('The Milestone 1 seed command only accepts a local PostgreSQL URL');
}

process.stdout.write(
  `${JSON.stringify({
    body: 'database_seed_complete',
    records_created: 0,
    severity_text: 'INFO',
    timestamp: new Date().toISOString(),
  })}\n`,
);
