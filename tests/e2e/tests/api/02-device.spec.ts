import { test, expect } from '../../helpers/fixtures';
import { isUuid } from '../../helpers/api-client';

test.describe('Device Registration', () => {
  test('3. registers a device for an authenticated trader', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const res = await api.post('/v1/devices', {
      platform: 'android',
      deviceLabel: 'Test Phone',
      appVersion: '1.0.0',
      osVersion: '15',
    });
    expect(res.status()).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(isUuid(body['id'] as string)).toBe(true);
    expect(body['status']).toBe('ACTIVE');
    expect(body['deviceLabel']).toBe('Test Phone');
  });

  test('rejects device registration without auth', async ({ api }) => {
    const res = await api.post('/v1/devices', { platform: 'android' });
    expect(res.status()).toBe(401);
  });

  test('rejects duplicate active device registration', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    await api.post('/v1/devices', { platform: 'android', deviceLabel: 'First Phone' });
    const res = await api.post('/v1/devices', { platform: 'android', deviceLabel: 'Second Phone' });
    // Only one ACTIVE device per user
    expect(res.status()).toBe(409);
  });

  test('returns current device info', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    await api.post('/v1/devices', { platform: 'android', deviceLabel: 'My Device' });
    const res = await api.get('/v1/devices/current');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    const data = body['data'] as Record<string, unknown> | null;
    expect(data).not.toBeNull();
    if (data === null) throw new Error('Expected current device data');
    expect(data['deviceLabel']).toBe('My Device');
  });

  test('updates device label', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    await api.post('/v1/devices', { platform: 'android', deviceLabel: 'Old Label' });
    const res = await api.put('/v1/devices/current/label', { deviceLabel: 'New Label' });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['deviceLabel']).toBe('New Label');
  });

  test('unregisters device', async ({ api, traderEmail, traderPassword }) => {
    const tokens = await api.signup(traderEmail, traderPassword, 'Test Trader');

    await api.post('/v1/devices', { platform: 'android' });
    const res = await api.del('/v1/devices/current');
    expect(res.status()).toBe(204);

    // Revoking the device ends the session that registered it: the device can
    // neither use its access token nor refresh into a new one.
    const check = await api.get('/v1/devices/current');
    expect(check.status()).toBe(401);
    const refreshed = await api.post('/v1/auth/refresh', { refreshToken: tokens.refreshToken });
    expect(refreshed.status()).toBe(401);

    // Signed in again, the account has no device.
    await api.login(traderEmail, traderPassword);
    const after = await api.get('/v1/devices/current');
    expect(after.status()).toBe(200);
    const body = (await after.json()) as Record<string, unknown>;
    expect(body['data']).toBeNull();
  });

  // The spec: revoking a device revokes "device and its sessions".
  test('revoking a device ends every session named for it', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const registered = await api.post('/v1/devices', { platform: 'android' });
    const device = (await registered.json()) as Record<string, unknown>;

    // A second sign-in that names the device.
    const onDevice = await api.post('/v1/auth/login', {
      email: traderEmail,
      password: traderPassword,
      deviceId: device['id'],
    });
    expect(onDevice.status()).toBe(200);
    const deviceTokens = (await onDevice.json()) as Record<string, string>;

    // Revoke from the first session, then try the second.
    expect((await api.del('/v1/devices/current')).status()).toBe(204);
    expect((await api.get('/v1/auth/sessions')).status()).toBe(401);
    api.setTokens({
      accessToken: deviceTokens['accessToken'] ?? '',
      refreshToken: deviceTokens['refreshToken'] ?? '',
    });
    expect((await api.get('/v1/auth/sessions')).status()).toBe(401);
    const refreshed = await api.post('/v1/auth/refresh', {
      refreshToken: deviceTokens['refreshToken'] ?? '',
    });
    expect(refreshed.status()).toBe(401);
  });

  test('a sign-in may name only an active device of the account', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const stranger = await api.post('/v1/auth/login', {
      email: traderEmail,
      password: traderPassword,
      deviceId: '00000000-0000-4000-8000-000000000000',
    });
    expect(stranger.status()).toBe(400);
  });
});
