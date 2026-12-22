import { expect, test as base } from '@playwright/test';
import { ApiClient, randomEmail, validPassword } from './api-client';

export interface TestFixtures {
  api: ApiClient;
  traderEmail: string;
  traderPassword: string;
  adminEmail: string;
  adminPassword: string;
  apiBaseUrl: string;
  adminBaseUrl: string;
}

export const test = base.extend<TestFixtures>({
  apiBaseUrl: ['http://localhost:3001', { option: true }],
  adminBaseUrl: ['http://localhost:4000', { option: true }],
  adminEmail: [process.env['E2E_ADMIN_EMAIL'] ?? '', { option: true }],
  adminPassword: [process.env['E2E_ADMIN_PASSWORD'] ?? '', { option: true }],
  traderEmail: async ({}, use) => {
    await use(randomEmail());
  },
  traderPassword: async ({}, use) => {
    await use(validPassword());
  },
  api: async ({ apiBaseUrl, request }, use) => {
    const client = new ApiClient(apiBaseUrl, request);
    await use(client);
  },
});

export { expect };

/**
 * Whether staff accounts exist to sign into the dashboard with. Nothing in
 * the repository creates staff accounts, so routes and pages that need one
 * are skipped until an operator provides them.
 */
export const staffConfigured = [
  process.env['E2E_ADMIN_EMAIL'],
  process.env['E2E_ADMIN_PASSWORD'],
  process.env['E2E_SUPPORT_EMAIL'],
  process.env['E2E_SUPPORT_PASSWORD'],
].every((value) => Boolean(value));

export function describeIf(condition: boolean, name: string, fn: () => void): void {
  if (condition) {
    base.describe(name, fn);
  } else {
    base.describe.skip(name, fn);
  }
}
