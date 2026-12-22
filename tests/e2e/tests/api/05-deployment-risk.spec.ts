import { expect, staffConfigured, test } from '../../helpers/fixtures';
import { isUuid, waitForCondition } from '../../helpers/api-client';
import { deployVerifiedEa } from '../../helpers/deployments';
import { buildSyntheticEx5 } from '../../helpers/synthetic-ex5';

// Shared across tests: the declared size is derived from the body so the two
// can never drift apart.
const syntheticEa = buildSyntheticEx5();

test.describe('Deployment Lifecycle', () => {
  test('9. creates a deployment for a verified artifact', async ({
    api,
    traderEmail,
    traderPassword,
    adminEmail,
    adminPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    // The broker catalog is seed data. Where it is missing it can only be
    // created by staff, and nothing in the repository creates staff accounts.
    let brokers = (await (await api.get('/v1/brokers')).json()) as Array<Record<string, unknown>>;
    if (brokers.length === 0) {
      test.skip(!staffConfigured, 'E2E staff credentials are not configured');
      await test.step('seed broker via admin', async () => {
        await api.login(adminEmail, adminPassword);
        const br = await api.post('/v1/admin/brokers', { name: 'E2E Broker' });
        if (br.status() === 201) {
          const b = (await br.json()) as Record<string, unknown>;
          await api.post(`/v1/admin/brokers/${b['id']}/servers`, {
            name: 'E2E-Demo',
            isDemo: true,
          });
        }
        // Re-login as trader
        await api.login(traderEmail, traderPassword);
      });
    }
    const finalBrokersRes = await api.get('/v1/brokers');
    brokers = (await finalBrokersRes.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers available');
    const serversRes = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await serversRes.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No broker servers available');
    const serverId = servers[0]!['id'] as string;

    // Create trading account
    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: serverId,
      accountNumber: `999${Math.floor(Math.random() * 100000)}`,
      accountLabel: 'E2E Demo',
      password: 'AccountP@ss123!',
    });
    expect(acctRes.status()).toBe(201);
    const account = (await acctRes.json()) as Record<string, unknown>;
    expect(isUuid(account['id'] as string)).toBe(true);

    // Upload artifact and wait for READY
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Deployment Test EA',
      originalFilename: 'deploy-test.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    expect(initRes.status()).toBe(201);
    const initBody = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(initBody['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${initBody['id']}/verify`);

    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${initBody['id']}`);
        if (!r.ok()) return false;
        const b = (await r.json()) as Record<string, unknown>;
        return b['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const artifactRes = await api.get(`/v1/artifacts/${initBody['id']}`);
    const artifact = (await artifactRes.json()) as Record<string, unknown>;
    expect(artifact['status']).toBe('READY');

    // Create deployment
    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: artifact['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    expect(depRes.status()).toBe(201);
    const dep = (await depRes.json()) as Record<string, unknown>;
    expect(isUuid(dep['id'] as string)).toBe(true);
    // Creation queues provisioning and installation; the deployment is
    // PROVISIONING until the terminal reports back, and is never started.
    expect(dep['status']).toBe('PROVISIONING');
    expect(dep['accountLabel']).toBe('E2E Demo');
    expect(dep['artifactName']).toBe('Deployment Test EA');
  });

  test('10. trader starts deployment', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    // Create prerequisite data (simplified — reuse same pattern as test 9)
    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `998${Math.floor(Math.random() * 100000)}`,
      accountLabel: 'Start Test',
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Start EA',
      originalFilename: 'start.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    const init = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(init['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${init['id']}/verify`);
    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${init['id']}`);
        if (!r.ok()) return false;
        return ((await r.json()) as Record<string, unknown>)['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    const dep = (await depRes.json()) as Record<string, unknown>;

    // A new deployment is still provisioning, so start is refused for its
    // state before the activation gate is even consulted. Nothing may claim
    // the EA is running.
    const startRes = await api.post(`/v1/deployments/${dep['id']}/start`);
    expect(startRes.status()).toBe(409);
    const refused = (await startRes.json()) as Record<string, unknown>;
    expect(refused['message']).toBe('EA can start only after demo verification and installation');
    const after = await api.get(`/v1/deployments/${dep['id']}`);
    expect(((await after.json()) as Record<string, unknown>)['status']).toBe('PROVISIONING');
  });

  test('11. trader stops deployment', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    // Create deployment
    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `997${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Stop EA',
      originalFilename: 'stop.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    const init = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(init['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${init['id']}/verify`);
    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${init['id']}`);
        if (!r.ok()) return false;
        return ((await r.json()) as Record<string, unknown>)['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    const dep = (await depRes.json()) as Record<string, unknown>;

    // Nothing is running on a deployment that is still provisioning, so a stop
    // is refused rather than acknowledged.
    const stopRes = await api.post(`/v1/deployments/${dep['id']}/stop`);
    expect(stopRes.status()).toBe(409);
    const refused = (await stopRes.json()) as Record<string, unknown>;
    expect(refused['message']).toBe('EA is not running');
  });

  test('12. trader terminates deployment', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `996${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Term EA',
      originalFilename: 'term.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    const init = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(init['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${init['id']}/verify`);
    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${init['id']}`);
        if (!r.ok()) return false;
        return ((await r.json()) as Record<string, unknown>)['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    const dep = (await depRes.json()) as Record<string, unknown>;

    // Termination is admitted as a command, not performed on the spot: the
    // deployment only becomes TERMINATED once a terminal confirms the cleanup.
    const termRes = await api.post(`/v1/deployments/${dep['id']}/terminate`);
    expect(termRes.status()).toBe(202);
    const command = (await termRes.json()) as Record<string, unknown>;
    expect(command['commandType']).toBe('TERMINATE_DEPLOYMENT');
    expect(command['status']).toBe('CREATED');
    const after = await api.get(`/v1/deployments/${dep['id']}`);
    expect(((await after.json()) as Record<string, unknown>)['status']).toBe('PROVISIONING');
  });

  test('13. lists and gets deployment', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `995${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'List EA',
      originalFilename: 'list.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    const init = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(init['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${init['id']}/verify`);
    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${init['id']}`);
        if (!r.ok()) return false;
        return ((await r.json()) as Record<string, unknown>)['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'GBPUSD',
      timeframe: 'H4',
    });
    const dep = (await depRes.json()) as Record<string, unknown>;

    const listRes = await api.get('/v1/deployments');
    expect(listRes.status()).toBe(200);
    const list = (await listRes.json()) as Array<Record<string, unknown>>;
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((d) => d['id'] === dep['id'])).toBe(true);

    const getRes = await api.get(`/v1/deployments/${dep['id']}`);
    expect(getRes.status()).toBe(200);
    const got = (await getRes.json()) as Record<string, unknown>;
    expect(got['symbol']).toBe('GBPUSD');
    expect(got['timeframe']).toBe('H4');
  });

  test('14. terminal control endpoints respond', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `994${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'TermCtrl EA',
      originalFilename: 'ctrl.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    const init = (await initRes.json()) as Record<string, unknown>;
    await api.s3Put(init['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
    await api.post(`/v1/artifacts/${init['id']}/verify`);
    await waitForCondition(
      async () => {
        const r = await api.get(`/v1/artifacts/${init['id']}`);
        if (!r.ok()) return false;
        return ((await r.json()) as Record<string, unknown>)['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    const dep = (await depRes.json()) as Record<string, unknown>;
    const id = dep['id'] as string;

    const readEndpoints: Array<{ method: string; path: string }> = [
      { method: 'GET', path: `/v1/deployments/${id}/positions` },
      { method: 'GET', path: `/v1/deployments/${id}/orders` },
      { method: 'GET', path: `/v1/deployments/${id}/trade-history` },
      { method: 'GET', path: `/v1/deployments/${id}/logs` },
    ];

    for (const ep of readEndpoints) {
      const res = await api.get(ep.path);
      expect(res.status(), `${ep.method} ${ep.path} should return 200`).toBe(200);
    }

    // Control routes answer like command admission, never with a canned
    // success. This deployment is still PENDING, so each control is refused
    // for its state; close-* is additionally held by the M7 activation gate.
    const controlRoutes = [
      `/v1/deployments/${id}/restart-terminal`,
      `/v1/deployments/${id}/disable-automated-trading`,
      `/v1/deployments/${id}/positions/dummy-id/close`,
      `/v1/deployments/${id}/positions/close-all`,
    ];

    for (const path of controlRoutes) {
      const res = await api.post(path);
      expect(res.status(), `POST ${path} should be refused`).toBe(409);
      const body = (await res.json()) as Record<string, unknown>;
      expect(JSON.stringify(body)).not.toMatch(/"(restarting|disabled|closed)"/);
    }
  });

  test('15. rejects deployment on non-READY artifact', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');

    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `993${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    // Create artifact but do NOT verify (stays in PENDING/UPLOADING)
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Bad EA',
      originalFilename: 'bad.ex5',
      declarationAccepted: true,
      fileSizeBytes: 64,
    });
    const init = (await initRes.json()) as Record<string, unknown>;

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    expect(depRes.status()).toBe(403);
  });

  test('16. rejects deployment on another user artifact', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    // Register two users
    const email2 = `e2e-other-${Date.now()}@test.io`;
    await api.signup(traderEmail, traderPassword, 'Alice');

    const br = await api.get('/v1/brokers');
    const brokers = (await br.json()) as Array<Record<string, unknown>>;
    test.skip(brokers.length === 0, 'No brokers');
    const svr = await api.get(`/v1/brokers/${brokers[0]!['id']}/servers`);
    const servers = (await svr.json()) as Array<Record<string, unknown>>;
    test.skip(servers.length === 0, 'No servers');

    const acctRes = await api.post('/v1/trading-accounts', {
      brokerServerId: servers[0]!['id'],
      accountNumber: `992${Math.floor(Math.random() * 100000)}`,
      password: 'AccountP@ss123!',
    });
    const account = (await acctRes.json()) as Record<string, unknown>;

    // Alice creates an artifact
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Alice EA',
      originalFilename: 'alice.ex5',
      declarationAccepted: true,
      fileSizeBytes: 64,
    });
    const init = (await initRes.json()) as Record<string, unknown>;

    // Bob tries to use it
    await api.signup(email2, 'BobP@ss1234!', 'Bob');

    const depRes = await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: init['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    });
    // Another trader's artifact is answered exactly as an absent one.
    expect(depRes.status()).toBe(404);
  });
});

test.describe('Risk Monitoring', () => {
  test('17. refuses a policy for a deployment that does not exist', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');
    const res = await api.post('/v1/risk/policies', {
      deploymentId: '00000000-0000-4000-8000-000000000001',
      maxDailyLoss: '500.00',
      maxAccountDrawdown: '20.00',
    });
    expect(res.status()).toBe(404);
  });

  test('creates a policy for an owned deployment and reads it back', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');
    const deployment = await deployVerifiedEa(api, 'Policy Test EA');

    const res = await api.post(`/v1/deployments/${deployment['id']}/risk-policy`, {
      maxDailyLoss: '500.00',
      maxAccountDrawdown: '20.00',
    });
    expect(res.status()).toBe(201);
    const policy = (await res.json()) as Record<string, unknown>;
    expect(policy['deploymentId']).toBe(deployment['id']);
    expect(policy['status']).toBe('ACTIVE');

    const read = await api.get(`/v1/deployments/${deployment['id']}/risk-policy`);
    expect(read.status()).toBe(200);
    expect(((await read.json()) as Record<string, unknown>)['deploymentId']).toBe(deployment['id']);
  });

  test('18. lists risk incidents requires admin role', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');
    const res = await api.get('/v1/risk/incidents');
    expect(res.status()).toBe(403);
  });

  test('19. acknowledge risk incident', async ({ api, traderEmail, traderPassword }) => {
    await api.signup(traderEmail, traderPassword, 'Test Trader');
    const res = await api.post(
      '/v1/risk/incidents/00000000-0000-4000-8000-000000000002/acknowledge',
    );
    expect(res.status()).toBe(404);
  });
});
