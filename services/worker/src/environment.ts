import { baseRuntimeEnvironmentSchema, parseEnvironment, tcpPortSchema } from '@ruach/config';
import { z } from 'zod';

const workerEnvironmentSchema = baseRuntimeEnvironmentSchema.extend({
  HEALTH_HOST: z.string().min(1).default('127.0.0.1'),
  REDIS_URL: z
    .string()
    .url()
    .refine((value) => ['redis:', 'rediss:'].includes(new URL(value).protocol)),
  WORKER_PORT: tcpPortSchema.default(3002),
});

export type WorkerEnvironment = ReturnType<typeof loadWorkerEnvironment>;

export function loadWorkerEnvironment(source: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(workerEnvironmentSchema, source);
}
