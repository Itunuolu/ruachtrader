import { context, trace } from '@opentelemetry/api';
import { getCorrelationId } from './index.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogAttributes = Readonly<Record<string, unknown>>;

const sensitiveKeyPattern =
  /authorization|broker.*credential|cookie|encryption.*key|password|private.*key|secret|signed.*url|token/iu;

function sanitizeValue(key: string, value: unknown, seen: WeakSet<object>): unknown {
  if (sensitiveKeyPattern.test(key)) return '[REDACTED]';
  if (value instanceof Error) return { name: value.name, message: '[REDACTED]' };
  if (Array.isArray(value)) return value.map((entry) => sanitizeValue(key, entry, seen));
  if (value && typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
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

export interface LogSink {
  (line: string): void;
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
    const record: Record<string, unknown> = {
      body,
      correlation_id: getCorrelationId(),
      resource: { 'service.name': this.serviceName },
      severity_text: level.toUpperCase(),
      timestamp: new Date().toISOString(),
      attributes: redactAttributes(attributes),
    };
    if (spanContext) {
      record['span_id'] = spanContext.spanId;
      record['trace_id'] = spanContext.traceId;
    }
    this.sink(JSON.stringify(record));
  }
}
