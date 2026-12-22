import { type Queue } from 'bullmq';
import type { AuditSink } from '@ruach/audit';
import type { CommandStatus, OutboxMessage, PrismaClient, RiskActionType } from '@ruach/database';
import { riskIncidentActiveKey } from '@ruach/database';
import { type NotificationType } from '@ruach/notifications';
import { JsonLogger } from '@ruach/observability';
import {
  EvaluationEngine,
  SimpleDecimal,
  type EvaluationInput,
  type PolicyLimits,
  type Violation,
} from '@ruach/risk-monitor';
import { CONTROL_WORKER_QUEUE } from './foundation.js';
import { publishOutboxRow } from './outbox-relay.processor.js';

export interface RiskEvaluationJobData {
  policyId: string;
  deploymentId: string;
}

interface SafetyCommandIntent {
  readonly id: string;
  readonly commandType: string;
  readonly outbox: OutboxMessage;
}

const TRUSTED_SNAPSHOT_MAX_AGE_SECONDS = 15;
const SAFETY_COMMAND_TTL_MS = 60_000;
const SAFETY_JOB_OPTIONS = {
  attempts: 20,
  backoff: { type: 'exponential' as const, delay: 1_000 },
  removeOnComplete: true,
  removeOnFail: false,
};

function criticalViolation(rule: string, message: string): Violation {
  return {
    rule,
    limit: 'trusted_current_snapshot',
    actual: 'missing_or_invalid',
    severity: 'CRITICAL',
    message,
  };
}

function sumVolumes(values: ReadonlyArray<{ volume: { toString(): string } }>): SimpleDecimal {
  return values.reduce(
    (total, value) => total.plus(SimpleDecimal.fromString(value.volume.toString())),
    SimpleDecimal.fromString('0'),
  );
}

/**
 * Publishes the containment commands that the evaluation transaction already
 * committed together with their outbox records. A queue outage must neither
 * fail the evaluation nor lose the commands: the relay republishes the rows.
 */
async function publishSafetyCommands(
  commands: readonly SafetyCommandIntent[],
  prisma: PrismaClient,
  controlQueue: Queue,
  logger: JsonLogger,
): Promise<void> {
  const queues = { [CONTROL_WORKER_QUEUE]: controlQueue };
  for (const command of commands) {
    await publishOutboxRow(prisma, queues, command.outbox, logger);
  }
}

export async function processRiskEvaluation(
  job: { data: RiskEvaluationJobData; id?: string },
  prisma: PrismaClient,
  auditSink: AuditSink,
  notificationQueue: Queue,
  controlQueue: Queue,
  logger: JsonLogger = new JsonLogger('ruach-risk-evaluator'),
): Promise<void> {
  const { policyId, deploymentId } = job.data;
  const policy = await prisma.riskPolicy.findUnique({ where: { id: policyId } });
  if (policy === null || policy.deploymentId !== deploymentId) {
    await auditSink.append({
      action: 'RISK_EVALUATION_REJECTED',
      actorType: 'SYSTEM',
      targetType: 'RISK_POLICY',
      targetId: policyId,
      outcome: 'FAILED',
      metadataSafe: { reasonCode: 'POLICY_DEPLOYMENT_BINDING_INVALID' },
    });
    return;
  }
  if (policy.status !== 'ACTIVE') {
    await auditSink.append({
      action: 'RISK_EVALUATION_SKIPPED',
      actorType: 'SYSTEM',
      targetType: 'RISK_POLICY',
      targetId: policyId,
      outcome: 'REJECTED',
      reasonCode: 'POLICY_NOT_ACTIVE',
      metadataSafe: { deploymentId, policyStatus: policy.status },
    });
    return;
  }

  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    include: { terminalInstance: true },
  });
  if (deployment === null) {
    await auditSink.append({
      action: 'RISK_EVALUATION_REJECTED',
      actorType: 'SYSTEM',
      targetType: 'DEPLOYMENT',
      targetId: deploymentId,
      outcome: 'FAILED',
      metadataSafe: { reasonCode: 'DEPLOYMENT_NOT_FOUND' },
    });
    return;
  }

  const snapshot = await prisma.accountSnapshot.findFirst({
    where: {
      deploymentId,
      schemaVersion: 'RT-TELEMETRY-1',
      payloadDigest: { not: null },
      terminalInstanceId: deployment.terminalInstanceId,
    },
    orderBy: { sequence: 'desc' },
  });
  const positions =
    snapshot === null
      ? []
      : await prisma.positionSnapshot.findMany({
          where: { deploymentId, sequence: snapshot.sequence },
          orderBy: { ticket: 'asc' },
        });
  const orders =
    snapshot === null
      ? []
      : await prisma.orderSnapshot.findMany({
          where: { deploymentId, sequence: snapshot.sequence },
          orderBy: { ticket: 'asc' },
        });

  const trustViolations: Violation[] = [];
  if (
    policy.currency === null ||
    policy.maxAccountDrawdown === null ||
    policy.maxTotalOpenVolume === null ||
    policy.maxPositionCount === null ||
    policy.maxPendingOrderCount === null ||
    policy.maxPendingOrderVolume === null ||
    policy.equityFloor === null ||
    policy.marginLevelFloor === null
  ) {
    trustViolations.push(
      criticalViolation(
        'risk_policy_incomplete',
        'Risk policy is missing one or more mandatory account-wide safety limits',
      ),
    );
  }
  const terminal = deployment.terminalInstance;
  const snapshotAuthenticated =
    snapshot !== null &&
    terminal !== null &&
    snapshot.terminalInstanceId === terminal.id &&
    snapshot.payloadDigest !== null &&
    snapshot.sequence === terminal.lastValidTelemetrySequence &&
    snapshot.payloadDigest === terminal.lastValidTelemetryDigest &&
    snapshot.connected &&
    snapshot.isDemo &&
    snapshot.accountMode === 'HEDGING';
  if (!snapshotAuthenticated) {
    trustViolations.push(
      criticalViolation(
        'trusted_snapshot_missing_or_invalid',
        'Risk evaluation has no current assignment-bound authenticated demo snapshot',
      ),
    );
  }
  if (
    snapshotAuthenticated &&
    snapshot !== null &&
    policy.currency !== null &&
    snapshot.currency !== policy.currency
  ) {
    trustViolations.push(
      criticalViolation(
        'risk_currency_mismatch',
        'Risk policy currency does not match the authenticated account currency',
      ),
    );
  }

  let positionVolume: SimpleDecimal | null = null;
  let pendingOrderVolume: SimpleDecimal | null = null;
  if (snapshotAuthenticated && snapshot !== null) {
    positionVolume = sumVolumes(positions);
    pendingOrderVolume = sumVolumes(orders);
    if (
      snapshot.positionCount !== positions.length ||
      snapshot.pendingOrderCount !== orders.length
    ) {
      trustViolations.push(
        criticalViolation(
          'snapshot_exposure_count_mismatch',
          'Snapshot exposure counts do not match the bound account-wide observations',
        ),
      );
    }
    if (
      snapshot.totalOpenVolume === null ||
      !positionVolume.equals(SimpleDecimal.fromString(snapshot.totalOpenVolume.toString()))
    ) {
      trustViolations.push(
        criticalViolation(
          'snapshot_position_volume_mismatch',
          'Snapshot aggregate position volume does not match the bound positions',
        ),
      );
    }
  }

  const snapshotAgeSeconds =
    snapshot === null ? null : Math.floor((Date.now() - snapshot.capturedAt.getTime()) / 1_000);
  const toDecimal = (value: { toString(): string } | null): SimpleDecimal | null =>
    value === null ? null : SimpleDecimal.fromString(value.toString());
  const input: EvaluationInput = {
    dailyLoss: toDecimal(snapshotAuthenticated ? (snapshot?.dailyLoss ?? null) : null),
    currentDrawdown: toDecimal(snapshotAuthenticated ? (snapshot?.currentDrawdown ?? null) : null),
    totalOpenVolume: positionVolume,
    positionCount: snapshotAuthenticated ? positions.length : null,
    pendingOrderCount: snapshotAuthenticated ? orders.length : null,
    pendingOrderVolume,
    equity: toDecimal(snapshotAuthenticated ? (snapshot?.equity ?? null) : null),
    marginLevel: toDecimal(snapshotAuthenticated ? (snapshot?.marginLevel ?? null) : null),
    balance: toDecimal(snapshotAuthenticated ? (snapshot?.balance ?? null) : null),
    openPositions: snapshotAuthenticated
      ? positions.map((position) => ({
          symbol: position.symbol,
          volume: SimpleDecimal.fromString(position.volume.toString()),
        }))
      : [],
    snapshotAgeSeconds,
  };
  const limits: PolicyLimits = {
    maxDailyLoss: toDecimal(policy.maxDailyLoss),
    maxAccountDrawdown: toDecimal(policy.maxAccountDrawdown),
    maxTotalOpenVolume: toDecimal(policy.maxTotalOpenVolume),
    maxPositionCount: policy.maxPositionCount,
    maxPendingOrderCount: policy.maxPendingOrderCount,
    maxPendingOrderVolume: toDecimal(policy.maxPendingOrderVolume),
    equityFloor: toDecimal(policy.equityFloor),
    marginLevelFloor: toDecimal(policy.marginLevelFloor),
    allowedSymbols: policy.allowedSymbols,
    terminalOfflineThresholdSeconds: Math.min(
      TRUSTED_SNAPSHOT_MAX_AGE_SECONDS,
      policy.terminalOfflineThreshold,
    ),
  };
  const engineOutput = new EvaluationEngine().evaluate(input, limits);
  const violations = [...trustViolations, ...engineOutput.violations];
  const passed = violations.length === 0;
  const inputTrusted = snapshotAuthenticated && trustViolations.length === 0;
  const evidenceKey =
    inputTrusted && snapshot?.payloadDigest
      ? `${policy.id}:${policy.version}:${snapshot.payloadDigest}`
      : `${policy.id}:${policy.version}:unsafe:${Math.floor(Date.now() / 5_000).toString()}`;

  const existingEvaluation = await prisma.riskEvaluation.findUnique({
    where: { evidenceKey },
  });
  if (existingEvaluation !== null) {
    // This evidence was already evaluated, and its containment commands were
    // committed together with their outbox records. Re-delivery is the outbox
    // relay's job; admitting anything here would duplicate the containment.
    return;
  }

  const newIncidents: Array<{
    id: string;
    severity: string;
    rule: string;
    message: string;
  }> = [];
  const transactionResult = await prisma.$transaction(async (tx) => {
    // Containment for one policy runs one at a time. Two evaluations that
    // both found the same violation would otherwise both look, both find no
    // incident, and both create one; the database refuses the second, which
    // would fail the whole containment. The lock orders them instead.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${policy.id}))`;
    const evaluation = await tx.riskEvaluation.create({
      data: {
        policyId,
        deploymentId,
        accountSnapshotId: inputTrusted ? snapshot?.id : null,
        snapshotSequence: inputTrusted ? snapshot?.sequence : null,
        snapshotPayloadDigest: inputTrusted ? snapshot?.payloadDigest : null,
        policyVersion: policy.version,
        evidenceKey,
        inputTrusted,
        currency: inputTrusted ? snapshot?.currency : null,
        snapshotAge: snapshotAgeSeconds,
        dailyLoss: input.dailyLoss?.toString() ?? null,
        currentDrawdown: input.currentDrawdown?.toString() ?? null,
        totalOpenVolume: input.totalOpenVolume?.toString() ?? null,
        positionCount: input.positionCount,
        pendingOrderCount: input.pendingOrderCount,
        pendingOrderVolume: input.pendingOrderVolume?.toString() ?? null,
        equity: input.equity?.toString() ?? null,
        marginLevel: input.marginLevel?.toString() ?? null,
        balance: input.balance?.toString() ?? null,
        isStale: engineOutput.isStale,
        violations: JSON.parse(JSON.stringify(violations)) as never,
        passed,
      },
    });

    if (passed && snapshot?.payloadDigest && terminal !== null) {
      const bound = await tx.terminalInstance.updateMany({
        where: {
          id: terminal.id,
          deploymentId,
          lastValidTelemetrySequence: snapshot.sequence,
          lastValidTelemetryDigest: snapshot.payloadDigest,
        },
        data: {
          lastPassedRiskEvaluationAt: new Date(),
          lastPassedRiskEvaluationId: evaluation.id,
          lastPassedRiskSnapshotDigest: snapshot.payloadDigest,
          lastPassedRiskPolicyVersion: policy.version,
        },
      });
      if (bound.count !== 1) {
        throw new Error('Trusted telemetry changed during risk evidence persistence');
      }
      return { evaluationId: evaluation.id, safetyCommands: [] as SafetyCommandIntent[] };
    }

    if (terminal !== null) {
      await tx.terminalInstance.updateMany({
        where: { id: terminal.id, deploymentId },
        data: {
          lastPassedRiskEvaluationAt: null,
          lastPassedRiskEvaluationId: null,
          lastPassedRiskSnapshotDigest: null,
          lastPassedRiskPolicyVersion: null,
        },
      });
    }

    const quarantined = await tx.deployment.updateMany({
      where: {
        id: deploymentId,
        status: { notIn: ['QUARANTINED', 'TERMINATED'] },
      },
      data: {
        status: 'QUARANTINED',
        eaStatus: 'DISABLED',
        safetyEpoch: { increment: 1 },
        version: { increment: 1 },
        lastError: 'Risk monitoring triggered fail-safe containment',
      },
    });
    const fencedDeployment = await tx.deployment.findUnique({
      where: { id: deploymentId },
      select: {
        safetyEpoch: true,
        controlPlaneEpoch: true,
        terminalInstanceId: true,
      },
    });
    if (fencedDeployment === null) {
      throw new Error('Deployment disappeared during risk containment');
    }

    let primaryIncidentId: string | null = null;
    for (const violation of violations) {
      // The active key is what the database keeps unique per policy and rule.
      const activeKey = riskIncidentActiveKey(policyId, violation.rule);
      let incident = await tx.riskIncident.findUnique({ where: { activeKey } });
      if (incident === null) {
        incident = await tx.riskIncident.create({
          data: {
            policyId,
            deploymentId,
            accountSnapshotId: inputTrusted ? snapshot?.id : null,
            incidentType: violation.rule,
            severity: violation.severity,
            status: 'OPEN',
            message: violation.message,
            details: JSON.parse(JSON.stringify(violation)) as never,
            activeKey,
          },
        });
        newIncidents.push({
          id: incident.id,
          severity: violation.severity,
          rule: violation.rule,
          message: violation.message,
        });
      }
      primaryIncidentId ??= incident.id;
    }

    const safetyCommands: SafetyCommandIntent[] = [];
    if (
      quarantined.count === 1 &&
      primaryIncidentId !== null &&
      fencedDeployment.terminalInstanceId !== null
    ) {
      const commandSpecs: ReadonlyArray<{
        commandType: string;
        actionType: RiskActionType;
      }> = [
        {
          commandType: 'DISABLE_AUTOMATED_TRADING',
          actionType: 'DISABLE_AUTOMATED_TRADING',
        },
        { commandType: 'STOP_EA', actionType: 'STOP_TERMINAL' },
        { commandType: 'CANCEL_PENDING_ORDERS', actionType: 'CANCEL_PENDING_ORDERS' },
      ];
      const issuedAt = new Date();
      for (const spec of commandSpecs) {
        const command = await tx.deploymentCommand.create({
          data: {
            deploymentId,
            terminalInstanceId: fencedDeployment.terminalInstanceId,
            commandType: spec.commandType,
            status: 'CREATED' as CommandStatus,
            payload: { riskEvaluationId: evaluation.id },
            payloadSchemaVersion: 1,
            controlPlaneEpoch: fencedDeployment.controlPlaneEpoch,
            safetyEpoch: fencedDeployment.safetyEpoch,
            issuedAt,
            expiresAt: new Date(issuedAt.getTime() + SAFETY_COMMAND_TTL_MS),
            idempotencyScope: `RISK_CONTAINMENT:${evaluation.id}:${spec.commandType}`,
            idempotencyKeyHash: `risk-containment-${evaluation.id}-${spec.commandType}`,
          },
        });
        const outbox = await tx.outboxMessage.create({
          data: {
            aggregateType: 'DEPLOYMENT_COMMAND',
            aggregateId: command.id,
            aggregateVersion: 1,
            eventType: 'DEPLOYMENT_COMMAND_CREATED',
            queueName: CONTROL_WORKER_QUEUE,
            jobName: spec.commandType.toLowerCase(),
            jobId: `risk-safety-${command.id}`,
            payload: { commandId: command.id, deploymentId, commandType: spec.commandType },
            jobOptions: SAFETY_JOB_OPTIONS,
          },
        });
        await tx.riskAction.create({
          data: {
            incidentId: primaryIncidentId,
            actionType: spec.actionType,
            status: 'PENDING',
            targetId: command.id,
          },
        });
        safetyCommands.push({ id: command.id, commandType: spec.commandType, outbox });
      }
      await tx.riskAction.create({
        data: {
          incidentId: primaryIncidentId,
          actionType: 'QUARANTINE_DEPLOYMENT',
          status: 'EXECUTED',
          targetId: deploymentId,
          executedAt: issuedAt,
          result: {
            riskEvaluationId: evaluation.id,
            safetyEpoch: fencedDeployment.safetyEpoch,
          },
        },
      });
      await tx.deploymentEvent.create({
        data: {
          deploymentId,
          eventType: 'RISK_CONTAINMENT_TRIGGERED',
          sourceType: 'SYSTEM',
          sourceId: 'risk-evaluator',
          occurredAt: issuedAt,
          safePayload: {
            riskEvaluationId: evaluation.id,
            safetyEpoch: fencedDeployment.safetyEpoch,
            commandIds: safetyCommands.map((command) => command.id),
          },
        },
      });
    }
    return { evaluationId: evaluation.id, safetyCommands };
  });

  await auditSink.append({
    action: passed ? 'RISK_EVALUATION_PASSED' : 'RISK_CONTAINMENT_TRIGGERED',
    actorType: 'SYSTEM',
    targetType: 'RISK_EVALUATION',
    targetId: transactionResult.evaluationId,
    outcome: passed ? 'SUCCEEDED' : 'ACCEPTED',
    metadataSafe: {
      deploymentId,
      policyId,
      policyVersion: policy.version,
      inputTrusted,
      snapshotDigest: inputTrusted ? snapshot?.payloadDigest : null,
      violationRules: violations.map((violation) => violation.rule),
      safetyCommandCount: transactionResult.safetyCommands.length,
    },
  });

  await publishSafetyCommands(transactionResult.safetyCommands, prisma, controlQueue, logger);
  for (const incident of newIncidents) {
    const notificationType = mapSeverityToNotificationType(incident.severity);
    await notificationQueue.add(
      'notify',
      {
        userId: deployment.userId,
        notificationType,
        title: getTitleForNotificationType(notificationType),
        body: incident.message,
        deploymentId,
        metadataSafe: {
          rule: incident.rule,
          severity: incident.severity,
          incidentId: incident.id,
        },
        channels: getChannelsForNotificationType(notificationType),
      },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 3_600 },
        removeOnFail: { age: 86_400 },
      },
    );
  }
}

function mapSeverityToNotificationType(severity: string): NotificationType {
  return severity === 'CRITICAL' || severity === 'HIGH' ? 'RISK_LIMIT_BREACHED' : 'RISK_WARNING';
}

function getChannelsForNotificationType(type: NotificationType): string[] {
  return type === 'RISK_LIMIT_BREACHED' ? ['IN_APP', 'PUSH', 'EMAIL'] : ['IN_APP', 'PUSH'];
}

function getTitleForNotificationType(type: NotificationType): string {
  return type === 'RISK_LIMIT_BREACHED' ? 'Risk Limit Breached' : 'Risk Warning';
}
