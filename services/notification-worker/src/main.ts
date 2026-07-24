import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { createFoundationHealthServer, JsonLogger } from '@ruach/observability';
import { loadNotificationWorkerEnvironment } from './environment';
import { NOTIFICATION_WORKER_QUEUE } from './foundation';

async function bootstrap(): Promise<void> {
  const environment = loadNotificationWorkerEnvironment();
  const logger = new JsonLogger('ruach-notification-worker');
  const connection = new IORedis(environment.REDIS_URL, {
    maxRetriesPerRequest: null,
  });
  const worker = new Worker(
    NOTIFICATION_WORKER_QUEUE,
    async (job) => {
      logger.warn('unsupported_notification_job_rejected', {
        jobId: job.id,
        jobName: job.name,
      });
      throw new Error('UNSUPPORTED_MILESTONE_1_JOB');
    },
    { connection },
  );
  const healthServer = createFoundationHealthServer({
    host: environment.HEALTH_HOST,
    port: environment.NOTIFICATION_WORKER_PORT,
    isReady: () => worker.isRunning(),
  });

  healthServer.listen(environment.NOTIFICATION_WORKER_PORT, environment.HEALTH_HOST, () => {
    logger.info('service_started', { port: environment.NOTIFICATION_WORKER_PORT });
  });

  worker.on('error', () => logger.error('notification_worker_runtime_error'));
  worker.on('failed', (job) => {
    logger.warn('notification_worker_job_failed', { jobId: job?.id });
  });

  const shutdown = async (): Promise<void> => {
    healthServer.close();
    await worker.close();
    await connection.quit();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void bootstrap();
