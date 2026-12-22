import type { APIResponse } from '@playwright/test';
import type { ApiClient } from './api-client';
import { sleep } from './api-client';
import { buildSyntheticEx5 } from './synthetic-ex5';

// The declared size is derived from the body so the two can never drift apart.
const syntheticEa = buildSyntheticEx5();

type Row = Record<string, unknown>;

async function mustBeCreated(response: APIResponse, what: string) {
  if (response.status() !== 201) {
    throw new Error(`${what} failed: ${response.status()} ${await response.text()}`);
  }
  return (await response.json()) as Row;
}

/**
 * Sets a trader up the way the app does: a demo account on the first server
 * of the catalog, a synthetic EA that is uploaded and verified until it is
 * READY, and a deployment of it. The client must already be signed in.
 */
export async function deployVerifiedEa(api: ApiClient, name: string): Promise<Row> {
  const brokers = (await (await api.get('/v1/brokers')).json()) as Row[];
  const brokerId = brokers[0]?.['id'];
  const servers = brokerId
    ? ((await (await api.get(`/v1/brokers/${brokerId}/servers`)).json()) as Row[])
    : [];
  const serverId = servers[0]?.['id'];
  if (serverId === undefined) throw new Error('The broker catalog has no server');

  const account = await mustBeCreated(
    await api.post('/v1/trading-accounts', {
      brokerServerId: serverId,
      accountNumber: `994${Math.floor(Math.random() * 100000)}`,
      accountLabel: `${name} account`,
      password: 'AccountP@ss123!',
    }),
    'Account creation',
  );

  const intent = await mustBeCreated(
    await api.post('/v1/artifacts/uploads', {
      displayName: name,
      originalFilename: 'deploy-test.ex5',
      declarationAccepted: true,
      fileSizeBytes: syntheticEa.length,
    }),
    'Asking for an upload',
  );
  await api.s3Put(intent['uploadUrl'] as string, syntheticEa, 'application/octet-stream');
  const verified = await api.post(`/v1/artifacts/${intent['id']}/verify`);
  if (!verified.ok()) {
    throw new Error(`Verification failed: ${verified.status()} ${await verified.text()}`);
  }

  // Scanning is done by a worker, so READY is waited for rather than assumed.
  const deadline = Date.now() + 60_000;
  for (;;) {
    const res = await api.get(`/v1/artifacts/${intent['id']}`);
    const artifact = (await res.json()) as Row;
    if (res.ok() && artifact['status'] === 'READY') break;
    if (Date.now() > deadline) {
      throw new Error(`The artifact did not become READY: ${String(artifact['status'])}`);
    }
    await sleep(2_000);
  }

  return mustBeCreated(
    await api.post('/v1/deployments', {
      accountId: account['id'],
      artifactId: intent['id'],
      symbol: 'EURUSD',
      timeframe: 'H1',
    }),
    'Deployment creation',
  );
}
