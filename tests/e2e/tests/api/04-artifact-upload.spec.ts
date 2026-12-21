import { test, expect } from '../../helpers/fixtures';
import { isUuid, waitForCondition } from '../../helpers/api-client';
import {
  buildSyntheticEx5,
  buildSyntheticEx5WithModuleReference,
} from '../../helpers/synthetic-ex5';

// Shared across tests: the declared size is derived from the body so the two
// can never drift apart.
const syntheticEa = buildSyntheticEx5();
// Plain `key=value` lines are the only settings content the server accepts.
const syntheticSettings = Buffer.from('Lots=0.10\nUseStopLoss=true');

test.describe('Artifact Upload and Scanning', () => {
  test('6. uploads an .ex5 artifact successfully', async ({ api, traderEmail, traderPassword }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    // Step 1: Initiate upload
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'My Expert Advisor',
      originalFilename: 'my-ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    expect(initRes.status()).toBe(201);
    const initBody = (await initRes.json()) as Record<string, unknown>;
    expect(isUuid(initBody['id'] as string)).toBe(true);
    expect(initBody['uploadUrl']).toBeDefined();
    // The object key is internal to storage and is never handed to the client.
    expect(initBody).not.toHaveProperty('storageKey');

    // Step 2: Upload file to S3 presigned URL
    const uploadRes = await api.s3Put(
      initBody['uploadUrl'] as string,
      syntheticEa,
      'application/octet-stream',
    );
    expect(uploadRes.ok()).toBe(true);

    // Step 3: Verify upload
    const verifyRes = await api.post(`/v1/artifacts/${initBody['id']}/verify`);
    expect(verifyRes.status()).toBe(200);
  });

  test('7. uploads and verifies an optional .set settings file', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    // Create artifact first
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'EA With Settings',
      originalFilename: 'ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    });
    expect(initRes.status()).toBe(201);
    const initBody = (await initRes.json()) as Record<string, unknown>;
    const detailPath = `/v1/artifacts/${initBody['id']}`;

    // Request the settings upload intent
    const settingsRes = await api.post(`${detailPath}/settings`, {
      originalFilename: 'ea-settings.set',
      fileSizeBytes: syntheticSettings.length,
    });
    expect(settingsRes.status()).toBe(201);
    const settingsBody = (await settingsRes.json()) as Record<string, unknown>;
    expect(settingsBody['uploadUrl']).toBeDefined();
    expect(settingsBody).not.toHaveProperty('storageKey');

    // Until the server has hashed the stored file, the detail says the
    // settings file is not verified, and a deployment must not be offered it.
    const beforeRes = await api.get(detailPath);
    expect(beforeRes.status()).toBe(200);
    const before = (await beforeRes.json()) as Record<string, unknown>;
    expect(before['settings']).toMatchObject({ verified: false });

    // Upload the file to storage, then let the server verify it: it hashes
    // the object it finds under its own key, never a key the client sends.
    const uploadRes = await api.s3Put(
      settingsBody['uploadUrl'] as string,
      syntheticSettings,
      'application/octet-stream',
    );
    expect(uploadRes.ok()).toBe(true);
    const verifyRes = await api.post(`${detailPath}/settings/verify`);
    expect(verifyRes.status()).toBe(200);

    const detailRes = await api.get(detailPath);
    const detail = (await detailRes.json()) as Record<string, unknown>;
    expect(detail['settings']).toMatchObject({
      verified: true,
      fileSizeBytes: syntheticSettings.length,
    });
    expect(JSON.stringify(detail)).not.toContain('storageKey');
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
      fileSizeBytes: syntheticEa.length,
    });
    const body = (await initRes.json()) as Record<string, unknown>;

    await api.s3Put(body['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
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

  test('rejects a DLL-importing artifact before scanning', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const dllEa = buildSyntheticEx5WithModuleReference('kernel32.dll');
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'DLL EA',
      originalFilename: 'dll-ea.ex5',
      declarationAccepted: true,
      fileSizeBytes: dllEa.length,
    });
    const initBody = (await initRes.json()) as Record<string, unknown>;

    await api.s3Put(initBody['uploadUrl'] as string, dllEa, 'application/octet-stream');

    const verifyRes = await api.post(`/v1/artifacts/${initBody['id']}/verify`);
    expect(verifyRes.status()).toBe(400);

    // The artifact must be left in a terminal rejected state, never queued for
    // scanning and never downloadable.
    const finalRes = await api.get(`/v1/artifacts/${initBody['id']}`);
    const finalBody = (await finalRes.json()) as Record<string, unknown>;
    expect(finalBody['status']).toBe('REJECTED');
    expect(finalBody['downloadUrl']).toBeNull();
  });

  test('rejects filler bytes that are not a compiled program', async ({
    api,
    traderEmail,
    traderPassword,
  }) => {
    await api.register(traderEmail, traderPassword, 'Test Trader');
    await api.login(traderEmail, traderPassword);

    const filler = Buffer.alloc(2_048, 0xeb);
    const initRes = await api.post('/v1/artifacts/uploads', {
      displayName: 'Filler EA',
      originalFilename: 'filler.ex5',
      declarationAccepted: true,
      fileSizeBytes: filler.length,
    });
    const initBody = (await initRes.json()) as Record<string, unknown>;

    await api.s3Put(initBody['uploadUrl'] as string, filler, 'application/octet-stream');

    const verifyRes = await api.post(`/v1/artifacts/${initBody['id']}/verify`);
    expect(verifyRes.status()).toBe(400);

    const finalRes = await api.get(`/v1/artifacts/${initBody['id']}`);
    expect(((await finalRes.json()) as Record<string, unknown>)['status']).toBe('REJECTED');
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
