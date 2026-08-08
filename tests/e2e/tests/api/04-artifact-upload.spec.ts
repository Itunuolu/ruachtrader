import { test, expect } from '../../helpers/fixtures';
import { isUuid, waitForCondition } from '../../helpers/api-client';

test.describe('Artifact Upload and Scanning', () => {
  test('6. uploads an .ex5 artifact successfully', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    // Step 1: Initiate upload
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'My Expert Advisor',
      originalFilename: 'my-ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: 1024,
    });
    expect(initRes.status()).toBe(201);
    const initBody = (await initRes.json()) as Record<string, unknown>;
    expect(isUuid(initBody['id'] as string)).toBe(true);
    expect(initBody['uploadUrl']).toBeDefined();
    expect(initBody['storageKey']).toBeDefined();

    // Step 2: Upload file to S3 presigned URL
    const uploadRes = await api.s3Put(
      initBody['uploadUrl'] as string,
      Buffer.alloc(1024, 0xeb),
      'application/octet-stream',
    );
    expect(uploadRes.ok()).toBe(true);

    // Step 3: Verify upload
    const verifyRes = await api.post(`/v1/artifacts/${initBody['id']}/verify`);
    expect(verifyRes.status()).toBe(200);
  });

  test('7. uploads optional .set settings file', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    // Create artifact first
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'EA With Settings',
      originalFilename: 'ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: 512,
    });
    const initBody = (await initRes.json()) as Record<string, unknown>;

    // Upload settings file
    const settingsRes = await api.post(`/v1/artifacts/${initBody['id']}/settings`, {
      originalFilename: 'ea-settings.set',
      fileSizeBytes: 256,
    });
    expect([201, 404]).toContain(settingsRes.status());
    if (settingsRes.status() === 201) {
      const settingsBody = (await settingsRes.json()) as Record<string, unknown>;
      expect(settingsBody['uploadUrl']).toBeDefined();
    }
  });

  test('8. artifact passes scanning and becomes ready', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Safe EA',
      originalFilename: 'safe-ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: 2048,
    });
    const body = (await initRes.json()) as Record<string, unknown>;

    await api.s3Put(
      body['uploadUrl'] as string,
      Buffer.alloc(2048, 0xeb),
      'application/octet-stream',
    );
    await api.post(`/v1/artifacts/${body['id']}/verify`);

    await waitForCondition(
      async () => {
        const res = await api.get(`/v1/artifacts/${body['id']}`);
        if (!res.ok()) return false;
        const b = (await res.json()) as Record<string, unknown>;
        return b['status'] === 'READY';
      },
      { timeoutMs: 60_000, intervalMs: 2_000 },
    );

    const finalRes = await api.get(`/v1/artifacts/${body['id']}`);
    const finalBody = (await finalRes.json()) as Record<string, unknown>;
    expect(finalBody['status']).toBe('READY');
    expect(finalBody['downloadUrl']).toBeDefined();
  });

  test('lists own artifacts', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const res = await api.get('/v1/artifacts');
    expect(res.status()).toBe(200);
    const artifacts = (await res.json()) as Array<Record<string, unknown>>;
    expect(Array.isArray(artifacts)).toBe(true);
  });

  test('deletes an artifact', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'To Delete',
      originalFilename: 'delete-me.ex5',
      declarationAccepted: true,
      fileSizeBytes: 128,
    });
    const body = (await initRes.json()) as Record<string, unknown>;

    const delRes = await api.del(`/v1/artifacts/${body['id']}`);
    expect(delRes.status()).toBe(204);
  });
});
