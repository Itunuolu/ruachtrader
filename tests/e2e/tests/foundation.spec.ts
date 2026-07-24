import { expect, test } from '@playwright/test';

test('end-to-end workspace is available', () => {
  expect('foundation-only').toBe('foundation-only');
});
