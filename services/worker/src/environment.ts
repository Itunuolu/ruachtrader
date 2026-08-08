import { baseRuntimeEnvironmentSchema, parseEnvironment, tcpPortSchema } from '@ruach/config';
import { z } from 'zod';

const workerEnvironmentSchema = baseRuntimeEnvironmentSchema.extend({
  HEALTH_HOST: z.string().min(1).default('127.0.0.1'),
  REDIS_URL: z
    .string()
    .url()
    .refine((value) => ['redis:', 'rediss:'].includes(new URL(value).protocol)),
  COMMAND_SIGNING_KEY: z.string().min(32),
  WORKER_PORT: tcpPortSchema.default(3002),
  S3_ENDPOINT: z.string().min(1).default('http://127.0.0.1:9000'),
  S3_REGION: z.string().min(1).default('local'),
  S3_WORKER_ACCESS_KEY: z.string().min(3),
  S3_WORKER_SECRET_KEY: z.string().min(16),
  MINIO_BUCKET: z.string().min(1).default('ruach-artifacts-local'),
  AUDIT_INTEGRITY_KEY: z.string().min(32),
  CLAMAV_HOST: z.string().min(1).default('127.0.0.1'),
  CLAMAV_PORT: tcpPortSchema.default(3310),
  CLAMAV_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  CLAMAV_DISABLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type WorkerEnvironment = ReturnType<typeof loadWorkerEnvironment>;

export function loadWorkerEnvironment(source: NodeJS.ProcessEnv = process.env) {
  const environment = parseEnvironment(workerEnvironmentSchema, source);
  if (
    environment.NODE_ENV === 'production' &&
    new URL(environment.S3_ENDPOINT).protocol !== 'https:'
  ) {
    throw new Error('S3_ENDPOINT must use HTTPS in production');
  }
  if (environment.NODE_ENV === 'production' && environment.CLAMAV_DISABLE) {
    throw new Error('CLAMAV_DISABLE cannot be enabled in production');
  }
  return environment;
}
