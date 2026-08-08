import { defineConfig } from '@playwright/test';

export default defineConfig({
  forbidOnly: true,
  fullyParallel: false,
  reporter: 'line',
  retries: 0,
  testDir: './tests',
  testMatch:
    process.env['RUN_INTEGRATION_TESTS'] === 'true' ? '**/*.spec.ts' : '**/foundation.spec.ts',
  timeout: 120_000,
  use: {
    baseURL: process.env['ADMIN_BASE_URL'] ?? 'http://localhost:4000',
    extraHTTPHeaders: {
      'x-correlation-id': 'playwright-e2e',
    },
  },
});
