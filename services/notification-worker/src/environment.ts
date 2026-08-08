import { baseRuntimeEnvironmentSchema, parseEnvironment, tcpPortSchema } from '@ruach/config';
import { z } from 'zod';

const notificationWorkerEnvironmentSchema = baseRuntimeEnvironmentSchema.extend({
  HEALTH_HOST: z.string().min(1).default('127.0.0.1'),
  MAIL_HOST: z.string().min(1),
  MAIL_PORT: tcpPortSchema,
  AUDIT_INTEGRITY_KEY: z.string().min(32),
  NOTIFICATION_WORKER_PORT: tcpPortSchema.default(3003),
  REDIS_URL: z
    .string()
    .url()
    .refine((value) => ['redis:', 'rediss:'].includes(new URL(value).protocol)),
});

export type NotificationWorkerEnvironment = ReturnType<typeof loadNotificationWorkerEnvironment>;

export function loadNotificationWorkerEnvironment(source: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(notificationWorkerEnvironmentSchema, source);
}
