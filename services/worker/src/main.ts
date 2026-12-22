import { Worker, Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { createFoundationHealthServer, JsonLogger } from '@ruach/observability';
import { loadWorkerEnvironment } from './environment.js';
import { CONTROL_WORKER_QUEUE, EA_SCAN_QUEUE, RISK_EVALUATION_QUEUE } from './foundation.js';
import { NOTIFICATION_QUEUE } from '@ruach/notifications';
import { processArtifactScan } from './artifact-scan.processor.js';
import { processRiskEvaluation, type RiskEvaluationJobData } from './risk-evaluation.processor.js';
import { processControlJob, type ControlJobData } from './control.processor.js';
import { processLeaseRecovery } from './lease-recovery.processor.js';
import { OUTBOX_RELAY_INTERVAL_MS, processOutbox } from './outbox-relay.processor.js';
import {
  AUDIT_VERIFY_INTERVAL_MS,
  processAuditVerification,
} from './audit-verification.processor.js';
import { getPrismaClient } from '@ruach/database';
import { PrismaAuditSink } from '@ruach/audit';

async function bootstrap(): Promise<void> {
  const environment = loadWorkerEnvironment();
  const logger = new JsonLogger('ruach-worker');
  const connection = new Redis(environment.REDIS_URL, {
    maxRetriesPerRequest: null,
  });

  const prisma = getPrismaClient();
  const auditSink = new PrismaAuditSink(prisma);

  const controlWorker = new Worker(
    CONTROL_WORKER_QUEUE,
    async (job) => {
      logger.info('control_job_received', {
        jobId: job.id,
        jobName: job.name,
        deploymentId: job.data.deploymentId,
      });
      await processControlJob(
        job.data as ControlJobData,
        prisma,
        auditSink,
        environment.COMMAND_SIGNING_KEY,
      );
    },
    { connection, concurrency: 1 },
  );

  const scanWorker = new Worker(
    EA_SCAN_QUEUE,
    async (job) => {
      logger.info('scan_job_received', { jobId: job.id, eaVersionId: job.data.eaVersionId });
      const scanArgs: Parameters<typeof processArtifactScan>[0] = {
        data: {
          eaVersionId: job.data.eaVersionId,
          storageKey: job.data.storageKey,
          sha256: job.data.sha256,
        },
        ...(job.id !== undefined ? { id: job.id } : {}),
        attemptsMade: job.attemptsMade,
        // The scan fails closed on its last attempt instead of being retried for good.
        ...(job.opts.attempts !== undefined ? { attempts: job.opts.attempts } : {}),
      };
      await processArtifactScan(scanArgs);
    },
    { connection, concurrency: 2 },
  );

  const riskQueue = new Queue(RISK_EVALUATION_QUEUE, { connection });
  const controlQueue = new Queue(CONTROL_WORKER_QUEUE, { connection });
  const notificationQueue = new Queue(NOTIFICATION_QUEUE, { connection });
  const scanQueue = new Queue(EA_SCAN_QUEUE, { connection });
  const outboxQueues = {
    [CONTROL_WORKER_QUEUE]: controlQueue,
    [EA_SCAN_QUEUE]: scanQueue,
  };

  const riskWorker = new Worker(
    RISK_EVALUATION_QUEUE,
    async (job) => {
      logger.info('risk_evaluation_job_received', {
        jobId: job.id,
        policyId: job.data.policyId,
        deploymentId: job.data.deploymentId,
      });
      const riskArgs: { data: RiskEvaluationJobData; id?: string } = {
        data: job.data,
        ...(job.id !== undefined ? { id: job.id } : {}),
      };
      await processRiskEvaluation(riskArgs, prisma, auditSink, notificationQueue, controlQueue);
    },
    { connection, concurrency: 1 },
  );

  const scheduleRiskEvaluations = async (): Promise<void> => {
    try {
      const policies = await prisma.riskPolicy.findMany({
        where: { status: 'ACTIVE' },
      });
      for (const policy of policies) {
        const jobData: RiskEvaluationJobData = {
          policyId: policy.id,
          deploymentId: policy.deploymentId,
        };

        const jobOptions: JobsOptions = {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: { age: 3600 },
          removeOnFail: { age: 86400 },
          jobId: `risk-${policy.id}-${Math.floor(Date.now() / 5_000).toString()}`,
        };
        await riskQueue.add('evaluate', jobData, jobOptions);
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      logger.error('risk_schedule_failed', { error: msg });
    }
  };

  const scheduleInterval = setInterval(scheduleRiskEvaluations, 5_000);

  const scheduleLeaseRecovery = async (): Promise<void> => {
    try {
      await processLeaseRecovery(prisma, auditSink, logger);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      logger.error('lease_recovery_failed', { error: msg });
    }
  };

  const leaseRecoveryInterval = setInterval(scheduleLeaseRecovery, 15_000);

  // Committed actions whose immediate publish failed, or whose publisher died
  // mid-publish, are republished from their outbox records.
  const scheduleOutboxRelay = async (): Promise<void> => {
    try {
      await processOutbox(prisma, outboxQueues, logger);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      logger.error('outbox_relay_failed', { error: msg });
    }
  };

  const outboxRelayInterval = setInterval(scheduleOutboxRelay, OUTBOX_RELAY_INTERVAL_MS);

  // The database refuses changes to audit events. This notices a change made
  // around it.
  const scheduleAuditVerification = async (): Promise<void> => {
    try {
      await processAuditVerification(
        prisma,
        auditSink,
        logger,
        Buffer.from(environment.AUDIT_INTEGRITY_KEY, 'utf8'),
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      logger.error('audit_verification_failed', { error: msg });
    }
  };

  const auditVerificationInterval = setInterval(
    scheduleAuditVerification,
    AUDIT_VERIFY_INTERVAL_MS,
  );

  const healthServer = createFoundationHealthServer({
    host: environment.HEALTH_HOST,
    port: environment.WORKER_PORT,
    isReady: () => controlWorker.isRunning() || scanWorker.isRunning() || riskWorker.isRunning(),
  });

  healthServer.listen(environment.WORKER_PORT, environment.HEALTH_HOST, () => {
    logger.info('service_started', { port: environment.WORKER_PORT });
  });

  controlWorker.on('error', () => logger.error('worker_runtime_error'));
  controlWorker.on('failed', (job) => {
    logger.warn('worker_job_failed', { jobId: job?.id });
  });

  scanWorker.on('error', () => logger.error('scan_worker_runtime_error'));
  scanWorker.on('failed', (job, err) => {
    logger.warn('scan_worker_job_failed', {
      jobId: job?.id,
      eaVersionId: job?.data?.eaVersionId,
      error: err?.message,
    });
  });

  riskWorker.on('error', () => logger.error('risk_worker_runtime_error'));
  riskWorker.on('failed', (job) => {
    logger.warn('risk_worker_job_failed', { jobId: job?.id, policyId: job?.data?.policyId });
  });

  const shutdown = async (): Promise<void> => {
    clearInterval(scheduleInterval);
    clearInterval(leaseRecoveryInterval);
    clearInterval(outboxRelayInterval);
    clearInterval(auditVerificationInterval);
    healthServer.close();
    await controlWorker.close();
    await scanWorker.close();
    await riskWorker.close();
    await riskQueue.close();
    await controlQueue.close();
    await notificationQueue.close();
    await scanQueue.close();
    await connection.quit();
    await prisma.$disconnect();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void bootstrap();
