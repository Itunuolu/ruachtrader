import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { createFoundationHealthServer, JsonLogger } from '@ruach/observability';
import { loadNotificationWorkerEnvironment } from './environment';
import { NOTIFICATION_WORKER_QUEUE } from './foundation';
import { processNotification } from './notification.processor';

interface PrismaClientLike {
  notification: unknown;
  notificationPreference: unknown;
  device: unknown;
  user: unknown;
  notificationDelivery: unknown;
  $transaction: unknown;
  $disconnect(): Promise<void>;
}

interface AuditSinkLike {
  append: (event: unknown) => Promise<unknown>;
}

async function getPrismaClient(): Promise<PrismaClientLike> {
  const mod: Record<string, unknown> = await import('@ruach/database');
  const getClient = mod['getPrismaClient'] as () => PrismaClientLike;
  return getClient();
}

async function getAuditSink(prisma: PrismaClientLike): Promise<AuditSinkLike> {
  const mod: Record<string, unknown> = await import('@ruach/audit');
  const PrismaAuditSink = mod['PrismaAuditSink'] as new (prisma: PrismaClientLike) => AuditSinkLike;
  return new PrismaAuditSink(prisma);
}

async function bootstrap(): Promise<void> {
  const environment = loadNotificationWorkerEnvironment();
  const logger = new JsonLogger('ruach-notification-worker');
  const connection = new IORedis(environment.REDIS_URL, {
    maxRetriesPerRequest: null,
  });

  const prisma = await getPrismaClient();
  const auditSink = await getAuditSink(prisma);

  const worker = new Worker(
    NOTIFICATION_WORKER_QUEUE,
    async (job) => {
      logger.info('notification_job_received', {
        jobId: job.id,
        notificationType: job.data.notificationType,
        userId: job.data.userId,
      });
      await processNotification({ data: job.data }, prisma as never, auditSink as never, logger);
    },
    { connection, concurrency: 5 },
  );

  const healthServer = createFoundationHealthServer({
    host: environment.HEALTH_HOST,
    port: environment.NOTIFICATION_WORKER_PORT,
    isReady: () => worker.isRunning(),
  });

  healthServer.listen(environment.NOTIFICATION_WORKER_PORT, environment.HEALTH_HOST, () => {
    logger.info('service_started', { port: environment.NOTIFICATION_WORKER_PORT });
  });

  worker.on('error', (error) =>
    logger.error('notification_worker_runtime_error', { error: error.message }),
  );
  worker.on('failed', (job) => {
    logger.warn('notification_worker_job_failed', {
      jobId: job?.id,
      notificationType: job?.data?.notificationType,
      userId: job?.data?.userId,
    });
  });

  const shutdown = async (): Promise<void> => {
    healthServer.close();
    await worker.close();
    await connection.quit();
    await prisma.$disconnect();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void bootstrap();
