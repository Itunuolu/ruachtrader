import type { AuditSink, AuditChainVerification } from '@ruach/audit';
import { verifyAuditChain } from '@ruach/audit';
import type { PrismaClient } from '@ruach/database';
import type { JsonLogger } from '@ruach/observability';

export const AUDIT_VERIFY_INTERVAL_MS = 10 * 60_000;

/**
 * Checks the whole audit chain and makes a broken one loud: an error in the
 * service log and an event in the audit log itself. The database already
 * refuses updates and deletes, so this is what notices a change made around
 * it. Nothing is repaired here; what a broken audit trail means for the
 * platform is an operator's decision.
 */
export async function processAuditVerification(
  prisma: PrismaClient,
  auditSink: AuditSink,
  logger: JsonLogger,
  integrityKey: Buffer,
): Promise<AuditChainVerification> {
  const result = await verifyAuditChain(prisma, integrityKey);
  if (result.broken === null) {
    if (result.complete) {
      logger.info('audit_chain_verified', { verified: result.verified });
    } else {
      logger.warn('audit_chain_check_incomplete', { verified: result.verified });
    }
    return result;
  }

  logger.error('audit_chain_broken', {
    verified: result.verified,
    eventId: result.broken.eventId,
    reason: result.broken.reason,
  });
  await auditSink.append({
    action: 'AUDIT_CHAIN_BROKEN',
    actorType: 'SYSTEM',
    targetType: 'AUDIT_EVENT',
    targetId: result.broken.eventId,
    outcome: 'FAILED',
    reasonCode: result.broken.reason,
    metadataSafe: { verifiedBefore: result.verified },
  });
  return result;
}
