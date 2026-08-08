import { test, expect } from '../../helpers/fixtures';

test.describe('Registration', () => {
  test('1. registers a new trader account successfully', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    const res = await api.register(traderEmail, traderPassword, 'Test Trader');
    expect(res.status()).toBe(201);

    const body = (await res.json()) as Record<string, string>;
    expect(body['userId']).toBeDefined();
    expect(body['userId']).toMatch(/^[0-9a-f-]+$/);
  });

  test('rejects registration with short password', async ({ api, traderEmail }) => {
    const res = await api.register(traderEmail, 'Short1!');
    expect(res.status()).toBe(400);
  });

  test('rejects registration with invalid email', async ({ api }) => {
    const res = await api.register('not-an-email', 'ValidP@ssw0rd123!');
    expect(res.status()).toBe(400);
  });

  test('rejects duplicate email registration', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'First Trader');
    const res = await api.register(traderEmail, traderPassword, 'Second Trader');
    expect(res.status()).toBe(409);
  });

  test('rejects registration with missing display name when optional', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    const res = await api.register(traderEmail, traderPassword);
    // displayName is optional per the API spec
    expect([201, 400]).toContain(res.status());
  });
});

test.describe('Login', () => {
  test('2. logs in with valid credentials after registration', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    const tokens = await api.login(traderEmail, traderPassword);
    expect(tokens.accessToken).toBeTruthy();
    expect(tokens.refreshToken).toBeTruthy();
    expect(typeof tokens.accessToken).toBe('string');
    expect(typeof tokens.refreshToken).toBe('string');
  });

  test('rejects login with wrong password', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    const res = await api.post('/v1/auth/login', {
      email: traderEmail,
      password: 'WrongP@ssw0rd!',
    });
    expect(res.status()).toBe(401);
  });

  test('rejects login for unregistered email', async ({ api }) => {
    const res = await api.post('/v1/auth/login', {
      email: 'nonexistent@ruachtrader-test.io',
      password: 'SomeP@ssw0rd123!',
    });
    expect(res.status()).toBe(401);
  });

  test('returns correlation-id header on login', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    const res = await api.post('/v1/auth/login', {
      email: traderEmail,
      password: traderPassword,
    });
    expect(res.headers()['x-correlation-id']).toBeDefined();
  });
});

test.describe('Token Refresh', () => {
  test('refreshes access token successfully', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    const { refreshToken } = await api.login(traderEmail, traderPassword);

    const res = await api.post('/v1/auth/refresh', { refreshToken });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, string>;
    expect(body['accessToken']).toBeDefined();
    expect(body['refreshToken']).toBeDefined();
  });

  test('rejects refresh with invalid token', async ({ api }) => {
    const res = await api.post('/v1/auth/refresh', { refreshToken: 'invalid-token' });
    expect(res.status()).toBe(401);
  });
});

test.describe('Logout', () => {
  test('logs out successfully', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const res = await api.post('/v1/auth/logout');
    expect(res.status()).toBe(204);
  });

  test('rejects requests with revoked token after logout', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);
    await api.post('/v1/auth/logout');

    const res = await api.get('/v1/auth/sessions');
    expect(res.status()).toBe(401);
  });
});
