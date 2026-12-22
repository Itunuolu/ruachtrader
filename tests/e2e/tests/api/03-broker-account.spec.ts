import { describeIf, expect, staffConfigured, test } from '../../helpers/fixtures';
import { isUuid } from '../../helpers/api-client';

// The API's staff routes take a staff access token from the same login route
// as a trader's; nothing in the repository creates staff accounts, so this
// runs only where an operator has provided them.
describeIf(staffConfigured, 'Broker Administration (staff)', () => {
  test('4. admin creates a broker and demo server', async ({ api, adminEmail, adminPassword }) => {
    await api.login(adminEmail, adminPassword);

    // Create broker
    const brokerRes = await api.post('/v1/admin/brokers', { name: 'Demo Broker Inc.' });
    expect(brokerRes.status()).toBe(201);
    const broker = (await brokerRes.json()) as Record<string, unknown>;
    expect(isUuid(broker['id'] as string)).toBe(true);
    expect(broker['name']).toBe('Demo Broker Inc.');
    expect(broker['status']).toBe('ACTIVE');

    // Create demo server for the broker
    const serverRes = await api.post(`/v1/admin/brokers/${broker['id']}/servers`, {
      name: 'DemoServer01',
      isDemo: true,
    });
    expect(serverRes.status()).toBe(201);
    const server = (await serverRes.json()) as Record<string, unknown>;
    expect(isUuid(server['id'] as string)).toBe(true);
    expect(server['name']).toBe('DemoServer01');
    expect(server['isDemo']).toBe(true);
  });
});

test.describe('Broker Administration', () => {
  test('lists brokers as authenticated trader', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const res = await api.get('/v1/brokers');
    expect(res.status()).toBe(200);
    const brokers = (await res.json()) as Array<Record<string, unknown>>;
    expect(Array.isArray(brokers)).toBe(true);
  });

  test('rejects broker creation by non-admin', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const res = await api.post('/v1/admin/brokers', { name: 'Rogue Broker' });
    expect(res.status()).toBe(403);
  });
});

test.describe('Trading Accounts', () => {
  test('5. trader adds a demo trading account', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    // Need a broker server first
    const brokersRes = await api.get('/v1/brokers');
    const brokers = (await brokersRes.json()) as Array<Record<string, unknown>>;

    test.skip(brokers.length === 0, 'No brokers available');
    const brokerId = brokers[0]!['id'] as string;
    const serversRes = await api.get(`/v1/brokers/${brokerId}/servers`);
    const servers = (await serversRes.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No broker servers available');

    const res = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `12345${Math.floor(Math.random() * 100000)}`,
      accountLabel: 'Demo Account',
      password: 'AccountP@ss123!',
    });
    expect(res.status()).toBe(201);
    const account = (await res.json()) as Record<string, unknown>;
    expect(isUuid(account['id'] as string)).toBe(true);
    expect(account['accountLabel']).toBe('Demo Account');
    // An account stays PENDING until the terminal has attested that it is a
    // demo account; only then does it become ACTIVE.
    expect(account['status']).toBe('PENDING');
  });

  test('rejects duplicate account number', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const brokersRes = await api.get('/v1/brokers');
    const brokers = (await brokersRes.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const serversRes = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await serversRes.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const accountNumber = `99999${Math.floor(Math.random() * 1000)}`;
    await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber,
      password: 'AccountP@ss123!',
    });
    const res = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber,
      password: 'AccountP@ss123!',
    });
    expect(res.status()).toBe(409);
  });

  test('lists own trading accounts', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const res = await api.get('/v1/trading-accounts');
    expect(res.status()).toBe(200);
    const accounts = (await res.json()) as Array<Record<string, unknown>>;
    expect(Array.isArray(accounts)).toBe(true);
  });
});
