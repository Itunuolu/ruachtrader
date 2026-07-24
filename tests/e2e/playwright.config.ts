import { defineConfig } from '@playwright/test';

export default defineConfig({
  forbidOnly: true,
  fullyParallel: false,
  reporter: 'line',
  retries: 0,
  testDir: './tests',
});
