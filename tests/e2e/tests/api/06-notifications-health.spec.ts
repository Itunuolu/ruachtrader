import { test, expect } from '../../helpers/fixtures';

test.describe('Notifications', () => {
  test('gets notification preferences', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const res = await api.get('/v1/notifications/preferences');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['inAppEnabled']).toBeDefined();
  });

  test('lists notifications', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const res = await api.get('/v1/notifications');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Array.isArray(body['items'])).toBe(true);
  });

  test('gets unread notification count', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const res = await api.get('/v1/notifications/unread-count');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(typeof body['unreadCount']).toBe('number');
  });
});

test.describe('Health Endpoints', () => {
  test('liveness check returns live', async ({ api }) => {
    const res = await api.get('/health/live');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['status']).toBe('live');
  });

  test('readiness check returns ready', async ({ api }) => {
    const res = await api.get('/health/ready');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['status']).toBe('ready');
  });
});

test.describe('Admin Dashboard', () => {
  test('admin can log into dashboard', async ({
    page,
    adminBaseUrl,
    adminEmail,
    adminPassword,
  }) => {
    test.skip(!adminEmail || !adminPassword, 'E2E staff credentials are not configured');
    await page.goto(`${adminBaseUrl}/login`);
    await page.fill('input[type="email"]', adminEmail);
    await page.fill('input[type="password"]', adminPassword);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('.page-title')).toContainText('Dashboard');
  });

  test('admin dashboard shows summary stats', async ({
    page,
    adminBaseUrl,
    adminEmail,
    adminPassword,
  }) => {
    test.skip(!adminEmail || !adminPassword, 'E2E staff credentials are not configured');
    await page.goto(`${adminBaseUrl}/login`);
    await page.fill('input[type="email"]', adminEmail);
    await page.fill('input[type="password"]', adminPassword);
    await page.click('button[type="submit"]');
    await expect(page.locator('.stat-card')).toHaveCount(8);
  });
});
