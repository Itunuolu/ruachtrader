import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PrismaClient, RiskPolicyStatus, RiskIncidentStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import { DI_TOKENS } from '../common/di-tokens.js';
import type { CreatePolicyInput, UpdatePolicyInput } from './dto/risk.dto.js';

const RECONCILIATION_REQUEST_LIFETIME_MS = 5 * 60_000;
const RECONCILIATION_EVIDENCE_MAX_AGE_MS = 15_000;
const ACTIVE_INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] as const;
const REQUIRED_CONTAINMENT_ACTIONS = [
  'DISABLE_AUTOMATED_TRADING',
  'STOP_TERMINAL',
  'CANCEL_PENDING_ORDERS',
] as const;

function serializeReconciliation(reconciliation: {
  readonly id: string;
  readonly requestedIncidentId: string;
  readonly deploymentId: string;
  readonly status: string;
  readonly requestedAt: Date;
  readonly requestExpiresAt: Date;
  readonly completedAt: Date | null;
}) {
  return {
    id: reconciliation.id,
    requestedIncidentId: reconciliation.requestedIncidentId,
    deploymentId: reconciliation.deploymentId,
    status: reconciliation.status,
    requestedAt: reconciliation.requestedAt,
    requestExpiresAt: reconciliation.requestExpiresAt,
    completedAt: reconciliation.completedAt,
  };
}

@Injectable()
export class RiskService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
  ) {}

  private async assertDeploymentAccess(
    userId: string,
    deploymentId: string,
    role = 'TRADER',
  ): Promise<void> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      select: { userId: true },
    });
    if (!deployment || (role !== 'PLATFORM_ADMIN' && deployment.userId !== userId)) {
      throw new NotFoundException('Risk resource not found');
    }
  }

  private async ownedPolicy(userId: string, policyId: string, role = 'TRADER') {
    const policy = await this.prisma.riskPolicy.findUnique({ where: { id: policyId } });
    if (policy === null) throw new NotFoundException('Risk policy not found');
    await this.assertDeploymentAccess(userId, policy.deploymentId, role);
    return policy;
  }

  private async ownedIncident(userId: string, incidentId: string, role = 'TRADER') {
    const incident = await this.prisma.riskIncident.findUnique({ where: { id: incidentId } });
    if (incident === null) throw new NotFoundException('Incident not found');
    await this.assertDeploymentAccess(userId, incident.deploymentId, role);
    return incident;
  }

  public async createPolicy(userId: string, input: CreatePolicyInput, correlationId?: string) {
    await this.assertDeploymentAccess(userId, input.deploymentId);
    const existing = await this.prisma.riskPolicy.findUnique({
      where: { deploymentId: input.deploymentId },
    });
    if (existing !== null) {
      throw new ConflictException('A risk policy already exists for this deployment');
    }

    const policy = await this.prisma.$transaction(async (tx) => {
      const created = await tx.riskPolicy.create({
        data: {
          deploymentId: input.deploymentId,
          currency: input.currency ?? null,
          maxDailyLoss: input.maxDailyLoss ?? null,
          maxAccountDrawdown: input.maxAccountDrawdown ?? null,
          maxTotalOpenVolume: input.maxTotalOpenVolume ?? null,
          maxPositionCount: input.maxPositionCount ?? null,
          maxPendingOrderCount: input.maxPendingOrderCount ?? null,
          maxPendingOrderVolume: input.maxPendingOrderVolume ?? null,
          equityFloor: input.equityFloor ?? null,
          marginLevelFloor: input.marginLevelFloor ?? null,
          allowedSymbols: input.allowedSymbols,
          terminalOfflineThreshold: input.terminalOfflineThreshold ?? 15,
          evaluationIntervalSec: input.evaluationIntervalSec ?? 5,
        },
      });
      await tx.deployment.update({
        where: { id: input.deploymentId },
        data: { riskPolicyId: created.id },
      });
      await this.auditSink.append(
        {
          action: 'RISK_POLICY_CREATED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'RISK_POLICY',
          targetId: created.id,
          outcome: 'ACCEPTED',
          ...(correlationId !== undefined && { correlationId }),
        },
        tx,
      );
      return created;
    });

    return policy;
  }

  public async getPolicy(userId: string, policyId: string) {
    await this.ownedPolicy(userId, policyId);
    const policy = await this.prisma.riskPolicy.findUnique({
      where: { id: policyId },
      include: {
        evaluations: { orderBy: { evaluatedAt: 'desc' }, take: 5 },
        incidents: {
          where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] as RiskIncidentStatus[] } },
          include: { actions: true },
        },
      },
    });
    if (policy === null) throw new NotFoundException('Risk policy not found');
    return policy;
  }

  public async getPolicyByDeployment(userId: string, deploymentId: string) {
    await this.assertDeploymentAccess(userId, deploymentId);
    const policy = await this.prisma.riskPolicy.findUnique({
      where: { deploymentId },
    });
    if (policy === null) throw new NotFoundException('Risk policy not found');
    return policy;
  }

  public async updatePolicy(
    userId: string,
    policyId: string,
    input: UpdatePolicyInput,
    correlationId?: string,
  ) {
    const policy = await this.ownedPolicy(userId, policyId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const value = await tx.riskPolicy.update({
        where: { id: policyId },
        data: {
          ...(input.maxDailyLoss !== undefined && { maxDailyLoss: input.maxDailyLoss }),
          ...(input.currency !== undefined && { currency: input.currency }),
          ...(input.maxAccountDrawdown !== undefined && {
            maxAccountDrawdown: input.maxAccountDrawdown,
          }),
          ...(input.maxTotalOpenVolume !== undefined && {
            maxTotalOpenVolume: input.maxTotalOpenVolume,
          }),
          ...(input.maxPositionCount !== undefined && { maxPositionCount: input.maxPositionCount }),
          ...(input.maxPendingOrderCount !== undefined && {
            maxPendingOrderCount: input.maxPendingOrderCount,
          }),
          ...(input.maxPendingOrderVolume !== undefined && {
            maxPendingOrderVolume: input.maxPendingOrderVolume,
          }),
          ...(input.equityFloor !== undefined && { equityFloor: input.equityFloor }),
          ...(input.marginLevelFloor !== undefined && { marginLevelFloor: input.marginLevelFloor }),
          ...(input.allowedSymbols !== undefined && { allowedSymbols: input.allowedSymbols }),
          ...(input.terminalOfflineThreshold !== undefined && {
            terminalOfflineThreshold: input.terminalOfflineThreshold,
          }),
          ...(input.evaluationIntervalSec !== undefined && {
            evaluationIntervalSec: input.evaluationIntervalSec,
          }),
          version: { increment: 1 },
        },
      });
      await tx.terminalInstance.updateMany({
        where: { deploymentId: policy.deploymentId },
        data: {
          lastPassedRiskEvaluationAt: null,
          lastPassedRiskEvaluationId: null,
          lastPassedRiskSnapshotDigest: null,
          lastPassedRiskPolicyVersion: null,
        },
      });
      await this.auditSink.append(
        {
          action: 'RISK_POLICY_UPDATED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'RISK_POLICY',
          targetId: policyId,
          outcome: 'ACCEPTED',
          ...(correlationId !== undefined && { correlationId }),
        },
        tx,
      );
      return value;
    });

    return updated;
  }

  public async pausePolicy(
    userId: string,
    policyId: string,
    correlationId?: string,
    role = 'TRADER',
  ) {
    const policy = await this.ownedPolicy(userId, policyId, role);
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: policy.deploymentId },
      select: { status: true },
    });
    if (deployment?.status === 'RUNNING') {
      throw new ConflictException('An active risk policy cannot be paused while an EA is running');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const value = await tx.riskPolicy.update({
        where: { id: policyId },
        data: { status: 'PAUSED' as RiskPolicyStatus, version: { increment: 1 } },
      });
      await tx.terminalInstance.updateMany({
        where: { deploymentId: policy.deploymentId },
        data: {
          lastPassedRiskEvaluationAt: null,
          lastPassedRiskEvaluationId: null,
          lastPassedRiskSnapshotDigest: null,
          lastPassedRiskPolicyVersion: null,
        },
      });
      await this.auditSink.append(
        {
          action: 'RISK_POLICY_PAUSED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'RISK_POLICY',
          targetId: policyId,
          outcome: 'ACCEPTED',
          ...(correlationId !== undefined && { correlationId }),
        },
        tx,
      );
      return value;
    });

    return updated;
  }

  public async resumePolicy(
    userId: string,
    policyId: string,
    correlationId?: string,
    role = 'TRADER',
  ) {
    const policy = await this.ownedPolicy(userId, policyId, role);

    const updated = await this.prisma.$transaction(async (tx) => {
      const value = await tx.riskPolicy.update({
        where: { id: policyId },
        data: { status: 'ACTIVE' as RiskPolicyStatus, version: { increment: 1 } },
      });
      await tx.terminalInstance.updateMany({
        where: { deploymentId: policy.deploymentId },
        data: {
          lastPassedRiskEvaluationAt: null,
          lastPassedRiskEvaluationId: null,
          lastPassedRiskSnapshotDigest: null,
          lastPassedRiskPolicyVersion: null,
        },
      });
      await this.auditSink.append(
        {
          action: 'RISK_POLICY_RESUMED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'RISK_POLICY',
          targetId: policyId,
          outcome: 'ACCEPTED',
          ...(correlationId !== undefined && { correlationId }),
        },
        tx,
      );
      return value;
    });

    return updated;
  }

  public async acknowledgeIncident(userId: string, incidentId: string, role = 'TRADER') {
    const incident = await this.ownedIncident(userId, incidentId, role);
    if (incident.status !== ('OPEN' as RiskIncidentStatus)) {
      throw new ConflictException('Incident is not in OPEN state');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const value = await tx.riskIncident.update({
        where: { id: incidentId },
        data: {
          status: 'ACKNOWLEDGED' as RiskIncidentStatus,
          acknowledgedAt: new Date(),
          acknowledgedBy: userId,
        },
      });
      await this.auditSink.append(
        {
          action: 'RISK_INCIDENT_ACKNOWLEDGED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'RISK_INCIDENT',
          targetId: incidentId,
          outcome: 'SUCCEEDED',
        },
        tx,
      );
      return value;
    });

    return updated;
  }

  public async resolveIncident(
    userId: string,
    incidentId: string,
    role = 'TRADER',
    idempotencyKey?: string,
    correlationId?: string,
  ) {
    try {
      return await this.requestIncidentReconciliation(
        userId,
        incidentId,
        role,
        idempotencyKey,
        correlationId,
      );
    } catch (error) {
      await this.auditSink.append({
        action: 'SAFETY_RECONCILIATION_REJECTED',
        actorType: 'USER',
        actorUserId: userId,
        targetType: 'RISK_INCIDENT',
        targetId: incidentId,
        outcome: 'REJECTED',
        reasonCode:
          error instanceof BadRequestException
            ? 'IDEMPOTENCY_INVALID'
            : error instanceof NotFoundException
              ? 'RESOURCE_NOT_FOUND'
              : error instanceof ConflictException
                ? 'PRECONDITION_FAILED'
                : 'INTERNAL_ERROR',
        ...(correlationId !== undefined && { correlationId }),
      });
      throw error;
    }
  }

  private async requestIncidentReconciliation(
    userId: string,
    incidentId: string,
    role: string,
    idempotencyKey?: string,
    correlationId?: string,
  ) {
    const incident = await this.ownedIncident(userId, incidentId, role);
    if (incident.status === ('RESOLVED' as RiskIncidentStatus)) {
      throw new ConflictException('Incident is already resolved');
    }
    const normalizedKey = idempotencyKey?.trim();
    if (!normalizedKey || normalizedKey.length > 128) {
      throw new BadRequestException('A valid Idempotency-Key header is required');
    }
    const idempotencyKeyHash = createHash('sha256')
      .update(`${userId}\u0000${incidentId}\u0000${normalizedKey}`, 'utf8')
      .digest('hex');
    const existing = await this.prisma.safetyReconciliation.findUnique({
      where: { idempotencyKeyHash },
    });
    if (existing) return serializeReconciliation(existing);

    const now = new Date();
    let reconciliation;
    try {
      reconciliation = await this.prisma.$transaction(async (tx) => {
        await tx.safetyReconciliation.updateMany({
          where: {
            deploymentId: incident.deploymentId,
            status: { in: ['PENDING', 'ISSUED'] },
            OR: [
              { requestExpiresAt: { lte: now } },
              {
                status: 'ISSUED',
                authorizationExpiresAt: { lte: now },
              },
            ],
          },
          data: { status: 'EXPIRED', version: { increment: 1 } },
        });

        const currentIncident = await tx.riskIncident.findUnique({
          where: { id: incidentId },
        });
        if (!currentIncident || currentIncident.deploymentId !== incident.deploymentId) {
          throw new NotFoundException('Incident not found');
        }
        if (currentIncident.status !== ('ACKNOWLEDGED' as RiskIncidentStatus)) {
          throw new ConflictException('Incident must be acknowledged before reconciliation');
        }

        const activeRequest = await tx.safetyReconciliation.findFirst({
          where: {
            deploymentId: incident.deploymentId,
            status: { in: ['PENDING', 'ISSUED'] },
          },
        });
        if (activeRequest) {
          throw new ConflictException('A safety reconciliation is already active');
        }

        const deployment = await tx.deployment.findUnique({
          where: { id: incident.deploymentId },
          include: { terminalInstance: true },
        });
        const terminal = deployment?.terminalInstance;
        if (
          !deployment ||
          deployment.status !== 'QUARANTINED' ||
          !terminal ||
          deployment.terminalInstanceId !== terminal.id ||
          !terminal.runtimeManifestDigest
        ) {
          throw new ConflictException(
            'Deployment must be quarantined with an assigned runtime before reconciliation',
          );
        }
        if (
          terminal.lastSafetyEvidenceStatus !== 'CONTAINED' ||
          terminal.lastSafetyEvidenceAt === null ||
          now.getTime() - terminal.lastSafetyEvidenceAt.getTime() >
            RECONCILIATION_EVIDENCE_MAX_AGE_MS ||
          terminal.lastSafetyManifestDigest !== terminal.runtimeManifestDigest ||
          terminal.lastSafetyEpoch !== deployment.safetyEpoch ||
          terminal.lastSafetyTelemetryDigest !== terminal.lastValidTelemetryDigest
        ) {
          throw new ConflictException('Current independent containment evidence is required');
        }

        const snapshot = await tx.accountSnapshot.findFirst({
          where: {
            deploymentId: deployment.id,
            terminalInstanceId: terminal.id,
            sequence: terminal.lastValidTelemetrySequence ?? -1,
            payloadDigest: terminal.lastValidTelemetryDigest ?? '',
          },
          orderBy: { capturedAt: 'desc' },
        });
        if (
          !snapshot ||
          now.getTime() - snapshot.capturedAt.getTime() > RECONCILIATION_EVIDENCE_MAX_AGE_MS ||
          !snapshot.connected ||
          !snapshot.isDemo ||
          snapshot.accountMode !== 'HEDGING' ||
          snapshot.automatedTrading ||
          snapshot.pendingOrderCount !== 0
        ) {
          throw new ConflictException(
            'Fresh stopped demo telemetry with zero pending orders is required',
          );
        }

        const policy = await tx.riskPolicy.findUnique({
          where: { deploymentId: deployment.id },
        });
        if (
          !policy ||
          policy.status !== ('ACTIVE' as RiskPolicyStatus) ||
          terminal.lastPassedRiskEvaluationAt === null ||
          terminal.lastPassedRiskEvaluationId === null ||
          terminal.lastPassedRiskSnapshotDigest !== snapshot.payloadDigest ||
          terminal.lastPassedRiskPolicyVersion !== policy.version
        ) {
          throw new ConflictException('Current passed risk evidence is required');
        }

        const activeIncidents = await tx.riskIncident.findMany({
          where: {
            deploymentId: deployment.id,
            status: { in: [...ACTIVE_INCIDENT_STATUSES] as RiskIncidentStatus[] },
          },
          include: { actions: true },
        });
        if (
          activeIncidents.length === 0 ||
          activeIncidents.some(
            (activeIncident) => activeIncident.status !== ('ACKNOWLEDGED' as RiskIncidentStatus),
          )
        ) {
          throw new ConflictException('Every active incident must be acknowledged');
        }
        if (
          activeIncidents.some((activeIncident) =>
            REQUIRED_CONTAINMENT_ACTIONS.some(
              (requiredType) =>
                !activeIncident.actions.some(
                  (action) => action.actionType === requiredType && action.status === 'EXECUTED',
                ),
            ),
          )
        ) {
          throw new ConflictException('Confirmed containment actions are required');
        }

        const created = await tx.safetyReconciliation.create({
          data: {
            requestedIncidentId: incidentId,
            deploymentId: deployment.id,
            terminalInstanceId: terminal.id,
            hostId: terminal.hostId,
            requestedBy: userId,
            idempotencyKeyHash,
            runtimeManifestDigest: terminal.runtimeManifestDigest,
            safetyEpoch: deployment.safetyEpoch,
            requestExpiresAt: new Date(now.getTime() + RECONCILIATION_REQUEST_LIFETIME_MS),
          },
        });
        await this.auditSink.append(
          {
            action: 'SAFETY_RECONCILIATION_REQUESTED',
            actorType: 'USER',
            actorUserId: userId,
            targetType: 'DEPLOYMENT',
            targetId: incident.deploymentId,
            outcome: 'ACCEPTED',
            ...(correlationId !== undefined && { correlationId }),
            metadataSafe: {
              reconciliationId: created.id,
              requestedIncidentId: incidentId,
            },
          },
          tx,
        );
        return created;
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        const raced = await this.prisma.safetyReconciliation.findUnique({
          where: { idempotencyKeyHash },
        });
        if (raced) return serializeReconciliation(raced);
        throw new ConflictException('A safety reconciliation is already active');
      }
      throw error;
    }
    return serializeReconciliation(reconciliation);
  }

  public async listIncidents(userId: string, deploymentId: string) {
    await this.assertDeploymentAccess(userId, deploymentId);
    return this.prisma.riskIncident.findMany({
      where: { deploymentId },
      orderBy: { createdAt: 'desc' },
      include: { actions: true },
    });
  }

  public async listActiveIncidents() {
    return this.prisma.riskIncident.findMany({
      where: {
        status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] as RiskIncidentStatus[] },
      },
      orderBy: { severity: 'desc' },
      include: { actions: { where: { status: 'PENDING' as const } } },
    });
  }

  public async getEvaluationHistory(userId: string, policyId: string, limit = 20) {
    await this.ownedPolicy(userId, policyId);
    return this.prisma.riskEvaluation.findMany({
      where: { policyId },
      orderBy: { evaluatedAt: 'desc' },
      take: limit,
    });
  }
}
