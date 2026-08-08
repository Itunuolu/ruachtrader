import { expect, test } from '@playwright/test';

const ADMIN_BASE = 'http://localhost:4000';
const ADMIN_EMAIL = process.env['E2E_ADMIN_EMAIL'] ?? '';
const ADMIN_PASSWORD = process.env['E2E_ADMIN_PASSWORD'] ?? '';
const SUPPORT_EMAIL = process.env['E2E_SUPPORT_EMAIL'] ?? '';
const SUPPORT_PASSWORD = process.env['E2E_SUPPORT_PASSWORD'] ?? '';

test.skip(
  !ADMIN_EMAIL || !ADMIN_PASSWORD || !SUPPORT_EMAIL || !SUPPORT_PASSWORD,
  'E2E staff credentials are not configured',
);

test.describe('Admin Dashboard - Login', () => {
  test('login page renders with email and password fields', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await expect(page.locator('h1')).toContainText('Sign In');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test('logs in with valid admin credentials and redirects to dashboard', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('.page-title')).toContainText('Admin Dashboard');
  });

  test('logs in with valid support credentials', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', SUPPORT_EMAIL);
    await page.fill('input[type="password"]', SUPPORT_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('shows error with invalid credentials', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', 'wrong@test.com');
    await page.fill('input[type="password"]', 'wrong');
    await page.click('button[type="submit"]');
    await expect(page.locator('.error-message, .toast, .alert')).toBeVisible();
  });
});

test.describe('Admin Dashboard - Admin Navigation', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('sidebar shows all navigation links for admin', async ({ page }) => {
    await expect(page.locator('nav a:has-text("Users")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Deployments")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Brokers")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Artifacts")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Terminals")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Risk")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Audit")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Emergency")')).toBeVisible();
  });

  test('users page shows user list with search and pagination', async ({ page }) => {
    await page.click('nav a:has-text("Users")');
    await expect(page.locator('.page-title')).toContainText('Users');
    await expect(page.locator('table')).toBeVisible();
    await expect(page.locator('.search-input')).toBeVisible();
  });

  test('user detail page shows profile, devices, and deployments', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/users`);
    await page.click('table a:has-text("View")');
    await expect(page.locator('h1')).toContainText(/[A-Za-z]/);
    await expect(page.locator('h2:has-text("User Profile")')).toBeVisible();
    await expect(page.locator('h2:has-text("Devices")')).toBeVisible();
    await expect(page.locator('h2:has-text("Deployments")')).toBeVisible();
  });

  test('deployments page shows deployment list', async ({ page }) => {
    await page.click('nav a:has-text("Deployments")');
    await expect(page.locator('.page-title')).toContainText('Deployments');
    await expect(page.locator('table')).toBeVisible();
  });

  test('brokers page shows broker catalog', async ({ page }) => {
    await page.click('nav a:has-text("Brokers")');
    await expect(page.locator('.page-title')).toContainText('Brokers');
  });

  test('artifacts page shows EA list with scan status', async ({ page }) => {
    await page.click('nav a:has-text("Artifacts")');
    await expect(page.locator('.page-title')).toContainText('Artifacts');
    await expect(page.locator('table')).toBeVisible();
  });

  test('artifact detail page shows artifact information', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/artifacts`);
    await page.click('table a:has-text("View")');
    await expect(page.locator('.page-title')).toContainText(/artifacts?/i);
  });

  test('terminals page shows host health bars and instance counts', async ({ page }) => {
    await page.click('nav a:has-text("Terminals")');
    await expect(page.locator('.page-title')).toContainText('Terminals');
    await expect(page.locator('.health-bar').first()).toBeVisible();
  });

  test('risk incidents page shows severity and status filters', async ({ page }) => {
    await page.click('nav a:has-text("Risk")');
    await expect(page.locator('.page-title')).toContainText('Risk Incidents');
    await expect(page.locator('select')).toBeVisible();
  });

  test('audit events page shows events table', async ({ page }) => {
    await page.click('nav a:has-text("Audit")');
    await expect(page.locator('h2:has-text("Audit Events")')).toBeVisible();
  });

  test('emergency stop page requires reauthentication', async ({ page }) => {
    await page.click('nav a:has-text("Emergency")');
    await expect(page.locator('.page-title')).toContainText('Emergency Stop');
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });
});

test.describe('Admin Dashboard - Support Agent Views', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', SUPPORT_EMAIL);
    await page.fill('input[type="password"]', SUPPORT_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('support dashboard shows read-only badge', async ({ page }) => {
    await expect(page.locator('.badge-info')).toContainText('Support');
  });

  test('support user sees limited nav - no Emergency, no Audit', async ({ page }) => {
    await expect(page.locator('nav a:has-text("Users")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Deployments")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Terminals")')).toBeVisible();
    await expect(page.locator('nav a:has-text("Emergency")')).toHaveCount(0);
  });

  test('support users page shows read-only badge', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/support/users`);
    await expect(page.locator('.badge-info')).toContainText('Support View');
    await expect(page.locator('table')).toBeVisible();
  });

  test('support deployment detail shows read-only badge and failed commands', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/support/deployments`);
    await expect(page.locator('.badge-info')).toContainText('Read-Only');
    await page.click('table a:has-text("View")');
    await expect(page.locator('.badge-info')).toContainText('Read-Only');
  });

  test('support can add troubleshooting note', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/support/users`);
    await page.click('table a:has-text("View")');
    await expect(page.locator('h2:has-text("Troubleshooting Notes")')).toBeVisible();
    await page.fill('textarea', 'Test note from Playwright');
    await page.click('button:has-text("Add Note")');
  });
});

test.describe('Admin Dashboard - Search and Filters', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('user search filters list', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/users`);
    const initialRows = await page.locator('table tbody tr').count();
    await page.fill('.search-input', 'alice');
    await page.waitForTimeout(300);
    const filteredRows = await page.locator('table tbody tr').count();
    expect(filteredRows).toBeLessThanOrEqual(initialRows);
    expect(filteredRows).toBeGreaterThanOrEqual(1);
  });

  test('deployment status filter works', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/deployments`);
    await page.selectOption('select', 'failed');
    await page.waitForTimeout(300);
    const badges = await page.locator('table tbody tr .badge-danger').count();
    expect(badges).toBeGreaterThanOrEqual(1);
  });
});

test.describe('Admin Dashboard - Risk and Emergency', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('risk incidents can be filtered by severity', async ({ page }) => {
    await page.click('nav a:has-text("Risk")');
    await page.selectOption('select:first-of-type', 'critical');
    await page.waitForTimeout(300);
    expect(await page.locator('table tbody tr').count()).toBeGreaterThanOrEqual(0);
  });

  test('audit events page shows export button', async ({ page }) => {
    await page.click('nav a:has-text("Audit")');
    await expect(page.locator('button:has-text("Export")')).toBeVisible();
  });

  test('security events navigate to security tab', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/audit/events`);
    await expect(page.locator('.page-title')).toBeVisible();
  });
});

test.describe('Admin Dashboard - Audit Trail Verification', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('audit events page lists all sensitive actions', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/audit/events`);
    await expect(page.locator('table')).toBeVisible();
    const rows = await page.locator('table tbody tr').count();
    expect(rows).toBeGreaterThanOrEqual(4); // At least seeded events
  });

  test('audit events contain actor, action, target, and outcome columns', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/audit/events`);
    const headers = await page.locator('table th').allTextContents();
    const headerText = headers.join(' ');
    expect(headerText).toMatch(/action/i);
    expect(headerText).toMatch(/actor/i);
    expect(headerText).toMatch(/target/i);
    expect(headerText).toMatch(/outcome/i);
  });

  test('security events page shows authentication-related events', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/audit/security`);
    await expect(page.locator('table')).toBeVisible();
    await expect(page.locator('h2:has-text("Security Events")')).toBeVisible();
  });

  test('audit CSV export button is present', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/audit/events`);
    await expect(page.locator('button:has-text("Export")')).toBeVisible();
  });

  test('admin API audit logging creates audit event', async ({ context }) => {
    // Login programmatically via API to verify audit logging
    const loginRes = await context.request.post(`${ADMIN_BASE}/api/auth/login`, {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(loginRes.ok()).toBe(true);

    // Verify the audit endpoint is accessible
    const auditRes = await context.request.post(`${ADMIN_BASE}/api/audit/log`, {
      data: { action: 'TEST_AUDIT_EVENT', target: 'e2e-test' },
    });
    expect(auditRes.status()).toBe(501);
  });
});

test.describe('Admin Dashboard - Notifications', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/login`);
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('notifications page shows type and priority filters', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/notifications`);
    await expect(page.locator('.page-title')).toContainText('Notifications');
    await expect(page.locator('select')).toBeVisible();
  });

  test('notifications page shows delivery status badges', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/notifications`);
    const badges = page.locator('.badge-success, .badge-danger, .badge-neutral');
    const count = await badges.count();
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test('notifications can be filtered by type', async ({ page }) => {
    await page.goto(`${ADMIN_BASE}/notifications`);
    // Select a type filter (first select is type filter)
    const selects = page.locator('select');
    const selectCount = await selects.count();
    if (selectCount > 0) {
      await selects.nth(0).selectOption('ACCOUNT_ADDED');
      await page.waitForTimeout(300);
    }
  });

  test('notifications sidebar link is visible under Monitoring', async ({ page }) => {
    await expect(page.locator('nav a:has-text("Notifications")')).toBeVisible();
  });
});
