import { defineConfig } from 'prisma/config';

const validationOnlyUrl = 'postgresql://localhost:5432/ruachtrader?schema=public';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.mjs',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? validationOnlyUrl,
  },
});
