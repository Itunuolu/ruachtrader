import { test, expect } from '../../helpers/fixtures';
import { isUuid } from '../../helpers/api-client';

test.describe('Device Registration', () => {
  test('3. registers a device for an authenticated trader', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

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
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    await api.post('/v1/devices', { platform: 'android', deviceLabel: 'First Phone' });
    const res = await api.post('/v1/devices', { platform: 'android', deviceLabel: 'Second Phone' });
    // Only one ACTIVE device per user
    expect(res.status()).toBe(409);
  });

  test('returns current device info', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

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
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    await api.post('/v1/devices', { platform: 'android', deviceLabel: 'Old Label' });
    const res = await api.put('/v1/devices/current/label', { deviceLabel: 'New Label' });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['deviceLabel']).toBe('New Label');
  });

  test('unregisters device', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    await api.post('/v1/devices', { platform: 'android' });
    const res = await api.del('/v1/devices/current');
    expect(res.status()).toBe(204);

    // Verify device is gone
    const check = await api.get('/v1/devices/current');
    const body = (await check.json()) as Record<string, unknown>;
    expect(body['data'] as Record<string, unknown> | null).toBeNull();
  });
});
