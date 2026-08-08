import type { PrismaClient, CommandStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import type { JsonLogger } from '@ruach/observability';

const MAX_LEASE_ATTEMPTS = 3;

export async function processLeaseRecovery(
  prisma: PrismaClient,
  auditSink: AuditSink,
  logger?: JsonLogger,
): Promise<{ reclaimed: number; expired: number }> {
  const staleCommands = await prisma.deploymentCommand.findMany({
    where: {
      status: 'CLAIMED' as CommandStatus,
      claimLeaseExpiresAt: { lt: new Date() },
    },
    take: 100,
  });

  let reclaimed = 0;
  let expired = 0;

  for (const cmd of staleCommands) {
    const nextAttempt = cmd.attemptCount + 1;

    if (nextAttempt >= MAX_LEASE_ATTEMPTS) {
      await prisma.deploymentCommand.update({
        where: { id: cmd.id },
        data: {
          status: 'EXPIRED' as CommandStatus,
          errorMessage: `Claim lease expired after ${nextAttempt} attempts`,
          completedAt: new Date(),
        },
      });

      await prisma.deploymentEvent.create({
        data: {
          deploymentId: cmd.deploymentId,
          commandId: cmd.id,
          eventType: 'COMMAND_EXPIRED',
          sourceType: 'SYSTEM',
          occurredAt: new Date(),
          safePayload: { reason: 'max_lease_attempts', attempts: nextAttempt },
        },
      });

      await auditSink.append({
        action: 'DEPLOYMENT_COMMAND_EXPIRED',
        actorType: 'SYSTEM',
        targetType: 'DEPLOYMENT_COMMAND',
        targetId: cmd.id,
        outcome: 'FAILED',
        metadataSafe: {
          deploymentId: cmd.deploymentId,
          commandType: cmd.commandType,
          reason: 'max_lease_attempts',
        },
      });

      expired++;
    } else {
      await prisma.deploymentCommand.update({
        where: { id: cmd.id },
        data: {
          status: 'QUEUED' as CommandStatus,
          claimOwnerId: null,
          claimLeaseExpiresAt: null,
          claimedAt: null,
          attemptCount: nextAttempt,
        },
      });

      await prisma.deploymentEvent.create({
        data: {
          deploymentId: cmd.deploymentId,
          commandId: cmd.id,
          eventType: 'COMMAND_REQUEUED',
          sourceType: 'SYSTEM',
          occurredAt: new Date(),
          safePayload: { attempt: nextAttempt },
        },
      });

      await auditSink.append({
        action: 'DEPLOYMENT_COMMAND_REQUEUED',
        actorType: 'SYSTEM',
        targetType: 'DEPLOYMENT_COMMAND',
        targetId: cmd.id,
        outcome: 'SUCCEEDED',
        metadataSafe: {
          deploymentId: cmd.deploymentId,
          commandType: cmd.commandType,
          attempt: nextAttempt,
        },
      });

      reclaimed++;
    }
  }

  if (staleCommands.length > 0 && logger) {
    logger.info('lease_recovery_complete', { reclaimed, expired, total: staleCommands.length });
  }

  return { reclaimed, expired };
}
