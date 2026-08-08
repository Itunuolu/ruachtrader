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

export function describeIf(condition: boolean, name: string, fn: () => void): void {
  if (condition) {
    base.describe(name, fn);
  } else {
    base.describe.skip(name, fn);
  }
}
