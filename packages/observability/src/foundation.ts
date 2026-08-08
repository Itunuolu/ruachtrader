import { createServer, type Server, type ServerResponse } from 'node:http';
import type { HealthResponse } from '@ruach/contracts';

export interface FoundationHealthServerOptions {
  readonly host: string;
  readonly port: number;
  readonly isReady: () => boolean | Promise<boolean>;
}

function writeJson(
  response: ServerResponse,
  statusCode: number,
  body: HealthResponse | { readonly status: 'not_found' },
): void {
  response.writeHead(statusCode, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(body));
}

export function createFoundationHealthServer(options: FoundationHealthServerOptions): Server {
  return createServer(async (request, response) => {
    if (request.method !== 'GET') {
      writeJson(response, 404, { status: 'not_found' });
      return;
    }
    if (request.url === '/health/live') {
      writeJson(response, 200, { status: 'live' });
      return;
    }
    if (request.url === '/health/ready') {
      const ready = await options.isReady();
      writeJson(response, ready ? 200 : 503, { status: ready ? 'ready' : 'not_ready' });
      return;
    }
    writeJson(response, 404, { status: 'not_found' });
  });
}
