import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { context, trace } from '@opentelemetry/api';
import type { HealthResponse } from '@ruach/contracts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogAttributes = Readonly<Record<string, unknown>>;
export type LogSink = (line: string) => void;

const correlationStorage = new AsyncLocalStorage<string>();
const sensitiveKeyPattern =
  /authorization|broker.*credential|cookie|encryption.*key|password|private.*key|secret|signed.*url|token/iu;

function sanitizeValue(key: string, value: unknown, seen: WeakSet<object>): unknown {
  if (sensitiveKeyPattern.test(key)) {
    return '[REDACTED]';
  }
  if (value instanceof Error) {
    return { name: value.name, message: '[REDACTED]' };
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(key, entry, seen));
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        sanitizeValue(childKey, childValue, seen),
      ]),
    );
  }
  return value;
}

export function redactAttributes(attributes: LogAttributes): Record<string, unknown> {
  const seen = new WeakSet<object>();
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key, sanitizeValue(key, value, seen)]),
  );
}

export function withCorrelationId<T>(correlationId: string, callback: () => T): T {
  return correlationStorage.run(correlationId, callback);
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore();
}

export class JsonLogger {
  public constructor(
    private readonly serviceName: string,
    private readonly sink: LogSink = (line) => {
      process.stdout.write(`${line}\n`);
    },
  ) {}

  public debug(body: string, attributes: LogAttributes = {}): void {
    this.write('debug', body, attributes);
  }

  public info(body: string, attributes: LogAttributes = {}): void {
    this.write('info', body, attributes);
  }

  public warn(body: string, attributes: LogAttributes = {}): void {
    this.write('warn', body, attributes);
  }

  public error(body: string, attributes: LogAttributes = {}): void {
    this.write('error', body, attributes);
  }

  private write(level: LogLevel, body: string, attributes: LogAttributes): void {
    const spanContext = trace.getSpan(context.active())?.spanContext();
    const record = {
      body,
      correlation_id: getCorrelationId(),
      resource: { 'service.name': this.serviceName },
      severity_text: level.toUpperCase(),
      span_id: spanContext?.spanId,
      timestamp: new Date().toISOString(),
      trace_id: spanContext?.traceId,
      attributes: redactAttributes(attributes),
    };
    this.sink(JSON.stringify(record));
  }
}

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
