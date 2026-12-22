import crypto from 'node:crypto';
import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { Queue } from 'bullmq';
import type {
  PrismaClient,
  Prisma,
  DeploymentStatus,
  CommandStatus,
  DeploymentCommand,
  RiskPolicyStatus,
  OutboxMessage,
} from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import { JsonLogger } from '@ruach/observability';
import { DI_TOKENS } from '../common/di-tokens.js';
import {
  CONTROL_QUEUE_NAME,
  commandOutboxData,
  publishOutboxRecord,
  toOutboxRecord,
  type OutboxJobOptions,
} from '../common/outbox.js';
import type { CreateDeploymentInput } from './dto/create-deployment.dto.js';
import type { AdmitCommandInput } from './dto/admit-command.dto.js';
import type { UpdateRiskPolicyInput, CreateRiskPolicyInput } from './dto/risk-policy.dto.js';

const DEPLOYMENT_INCLUDE = {
  account: { select: { accountLabel: true } },
  artifact: { select: { displayName: true, originalFilename: true } },
} as const;

const RUNTIME_MANIFEST_DIGEST = /^[0-9a-f]{64}$/;

const SAFETY_COMMANDS = new Set([
  'STOP_EA',
  'DISABLE_AUTOMATED_TRADING',
  'TERMINATE_DEPLOYMENT',
  'CLOSE_ALL',
]);

// Trade-affecting commands stay unreachable through every admission path,
// including the per-action routes, until the M7 activation gate is approved.
const ACTIVATION_GATED_COMMANDS = new Set([
  'START_EA',
  'ENABLE_AUTOMATED_TRADING',
  'CLOSE_POSITION',
  'CLOSE_ALL',
]);

function commandRefusalReasonCode(error: HttpException): string {
  if (error instanceof NotFoundException) return 'DEPLOYMENT_NOT_FOUND';
  if (error instanceof ForbiddenException) return 'COMMAND_FORBIDDEN';
  if (error instanceof ConflictException) {
    return error.message.startsWith('M7 activation gate:')
      ? 'ACTIVATION_GATE_CLOSED'
      : 'COMMAND_NOT_ADMISSIBLE';
  }
  return 'COMMAND_REFUSED';
}

// What a client may see about a command: its identity, its type, where it is
// in its life, and the explanation of its outcome. The stored row also holds
// what only the terminal agent and the control plane need: the payload with
// its internal object keys, the signature and nonce that authenticate the
// command to the agent, the idempotency key, the claim lease, the epochs and
// fences, and the agent's raw result.
function clientCommand(command: DeploymentCommand) {
  return {
    id: command.id,
    deploymentId: command.deploymentId,
    commandType: command.commandType,
    status: command.status,
    actorType: command.actorType,
    issuedAt: command.issuedAt,
    notBefore: command.notBefore,
    expiresAt: command.expiresAt,
    claimedAt: command.claimedAt,
    executingAt: command.executingAt,
    outcomeUnknownAt: command.outcomeUnknownAt,
    completedAt: command.completedAt,
    createdAt: command.createdAt,
    attemptCount: command.attemptCount,
    errorMessage: command.errorMessage,
    correlationId: command.correlationId,
  };
}

const COMMAND_STATE_PRECONDITIONS: Record<string, DeploymentStatus[]> = {
  PROVISION: ['PENDING'] as DeploymentStatus[],
  INSTALL_EA: ['PENDING'] as DeploymentStatus[],
  START_EA: ['STOPPED'] as DeploymentStatus[],
  STOP_EA: ['RUNNING', 'QUARANTINED'] as DeploymentStatus[],
  RESTART_TERMINAL: ['RUNNING', 'STOPPED'] as DeploymentStatus[],
  DISABLE_AUTOMATED_TRADING: ['RUNNING', 'QUARANTINED'] as DeploymentStatus[],
  ENABLE_AUTOMATED_TRADING: ['RUNNING'] as DeploymentStatus[],
  CANCEL_PENDING_ORDERS: ['RUNNING', 'STOPPED', 'QUARANTINED'] as DeploymentStatus[],
  CLOSE_POSITION: ['RUNNING'] as DeploymentStatus[],
  CLOSE_ALL: ['RUNNING', 'QUARANTINED'] as DeploymentStatus[],
  COLLECT_SNAPSHOT: ['RUNNING', 'STOPPED'] as DeploymentStatus[],
  // The approved graph ends a deployment from created, ready, stopped, failed,
  // degraded or quarantined, and never straight from RUNNING: stop first. A
  // deployment is created directly in PROVISIONING and nothing yet moves an
  // unclaimed provisioning to FAILED, so it stays terminable here rather than
  // stranding the trader's single deployment.
  TERMINATE_DEPLOYMENT: [
    'PENDING',
    'PROVISIONING',
    'STOPPED',
    'QUARANTINED',
    'FAILED',
  ] as DeploymentStatus[],
};

// Trader-facing wording for the two refusals the app shows most often. Every
// other command falls back to the generic state message.
const COMMAND_UNAVAILABLE_MESSAGE: Record<string, string> = {
  START_EA: 'EA can start only after demo verification and installation',
  STOP_EA: 'EA is not running',
};

const ADMITTED_COMMAND_JOB_OPTIONS: OutboxJobOptions = {
  removeOnComplete: true,
  removeOnFail: false,
};

const PROVISIONING_JOB_OPTIONS: OutboxJobOptions = {
  attempts: 20,
  backoff: { type: 'exponential', delay: 1_000 },
  removeOnComplete: true,
  removeOnFail: false,
};

@Injectable()
export class DeploymentsService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(DI_TOKENS.CONTROL_QUEUE) private readonly controlQueue: Queue,
  ) {}

  private readonly logger = new JsonLogger('ruach-api');

  // Called after the transaction that wrote the record. A queue outage here
  // only delays the job: the worker's outbox relay republishes from the row.
  private publishOutbox(row: OutboxMessage) {
    return publishOutboxRecord(
      this.prisma,
      { [CONTROL_QUEUE_NAME]: this.controlQueue },
      toOutboxRecord(row),
      this.logger,
    );
  }

  private async fetchWithIncludes(id: string) {
    return this.prisma.deployment.findUnique({
      where: { id },
      include: DEPLOYMENT_INCLUDE,
    });
  }

  private enrich(dep: Awaited<ReturnType<typeof this.fetchWithIncludes>>) {
    if (!dep) return null;
    const { account, artifact, ...rest } = dep;
    return {
      ...rest,
      accountLabel: account?.accountLabel ?? '',
      artifactName: artifact?.displayName ?? '',
      originalFilename: artifact?.originalFilename ?? '',
    };
  }

  public async create(userId: string, input: CreateDeploymentInput) {
    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: input.accountId },
      include: { brokerServer: { include: { broker: true } } },
    });
    // An account, artifact or version of another trader is answered exactly
    // as an absent one: the API does not reveal that it exists.
    if (!account || account.userId !== userId) {
      throw new NotFoundException('Account not found');
    }
    if (
      account.status === 'REMOVED' ||
      !account.brokerServer.isDemo ||
      account.brokerServer.name !== 'Deriv-Demo' ||
      account.brokerServer.broker.name !== 'Deriv' ||
      account.brokerServer.broker.status !== 'ACTIVE'
    ) {
      throw new ForbiddenException('Only an active Deriv-Demo account can be deployed');
    }

    const artifact = await this.prisma.eaArtifact.findUnique({
      where: { id: input.artifactId },
      include: { settings: true },
    });
    if (!artifact || artifact.userId !== userId) {
      throw new NotFoundException('Artifact not found');
    }

    if (artifact.status !== 'READY') {
      throw new ForbiddenException('Artifact is not ready for deployment');
    }

    let eaStorageKey = artifact.storageKey;
    let eaSha256 = artifact.sha256;
    if (input.versionId) {
      const version = await this.prisma.eaVersion.findUnique({
        where: { id: input.versionId },
      });
      if (!version || version.eaArtifactId !== artifact.id) {
        throw new NotFoundException('EA version not found');
      }
      eaStorageKey = version.storageKey;
      eaSha256 = version.sha256;
    }
    if (!eaSha256) {
      throw new ForbiddenException('Artifact is missing its verified SHA-256 digest');
    }
    if (input.setFileName && (!artifact.settings || !artifact.settings.sha256)) {
      throw new ForbiddenException('The selected EA has no approved settings artifact');
    }

    const creation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.deployment.create({
        data: {
          userId,
          accountId: input.accountId,
          artifactId: input.artifactId,
          versionId: input.versionId ?? null,
          setFileName: input.setFileName ?? null,
          symbol: input.symbol,
          timeframe: input.timeframe,
          status: 'PROVISIONING',
        },
      });

      const expiresAt = new Date(Date.now() + 3600000);
      const provisionCommand = await tx.deploymentCommand.create({
        data: {
          deploymentId: created.id,
          commandType: 'PROVISION',
          status: 'CREATED' as CommandStatus,
          payload: {} as Prisma.InputJsonValue,
          issuedAt: new Date(),
          expiresAt,
          idempotencyScope: `PROVISION:${created.id}`,
          idempotencyKeyHash: `provision-${created.id}`,
        },
      });
      const installCommand = await tx.deploymentCommand.create({
        data: {
          deploymentId: created.id,
          commandType: 'INSTALL_EA',
          status: 'CREATED' as CommandStatus,
          payload: {
            eaStorageKey,
            eaSha256,
            ...(input.setFileName && artifact.settings
              ? {
                  settingsStorageKey: artifact.settings.storageKey,
                  settingsSha256: artifact.settings.sha256,
                }
              : {}),
            symbol: input.symbol,
            timeframe: input.timeframe,
          } as Prisma.InputJsonValue,
          issuedAt: new Date(),
          expiresAt,
          idempotencyScope: `INSTALL_EA:${created.id}`,
          idempotencyKeyHash: `install-ea-${created.id}`,
        },
      });
      const outbox = [
        await tx.outboxMessage.create({
          data: commandOutboxData(
            provisionCommand.id,
            created.id,
            'PROVISION',
            PROVISIONING_JOB_OPTIONS,
          ),
        }),
        await tx.outboxMessage.create({
          data: commandOutboxData(
            installCommand.id,
            created.id,
            'INSTALL_EA',
            PROVISIONING_JOB_OPTIONS,
          ),
        }),
      ];
      return { deployment: created, outbox };
    });

    // Both commands are committed together with the records that deliver
    // them, so a queue outage at this point only delays provisioning.
    for (const record of creation.outbox) {
      await this.publishOutbox(record);
    }

    await this.auditSink.append({
      action: 'DEPLOYMENT_CREATED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'DEPLOYMENT',
      targetId: creation.deployment.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
    });

    return this.enrich(await this.fetchWithIncludes(creation.deployment.id));
  }

  public async findByUser(userId: string) {
    const deps = await this.prisma.deployment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: DEPLOYMENT_INCLUDE,
    });
    return deps.map((d) => {
      const enriched = this.enrich(d);
      if (!enriched) {
        throw new Error('Deployment enrichment failed');
      }
      return enriched;
    });
  }

  public async findById(userId: string, deploymentId: string) {
    const dep = await this.fetchWithIncludes(deploymentId);
    if (!dep || dep.userId !== userId) {
      throw new NotFoundException('Deployment not found');
    }
    const enriched = this.enrich(dep);
    if (!enriched) {
      throw new Error('Deployment enrichment failed');
    }
    return enriched;
  }

  public async updateStatus(userId: string, deploymentId: string, status: DeploymentStatus) {
    const dep = await this.findById(userId, deploymentId);
    await this.prisma.deployment.update({
      where: { id: deploymentId },
      data: { status, version: dep.version + 1 },
    });
    return this.findById(userId, deploymentId);
  }

  // Every route that admits a command goes through here, so ownership, state,
  // incident, safety-epoch, activation-gate, event and audit rules cannot be
  // bypassed by choosing a different route. A refused command is an audited
  // action, and a refusal never records the caller as the owner of a
  // deployment that was not found for them.
  public async admitCommand(
    userId: string,
    deploymentId: string,
    input: AdmitCommandInput,
    idempotencyKey?: string,
  ) {
    try {
      return await this.admitOwnedCommand(userId, deploymentId, input, idempotencyKey);
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      await this.auditCommandRefusal(userId, deploymentId, input.type, error);
      throw error;
    }
  }

  private async auditCommandRefusal(
    userId: string,
    deploymentId: string,
    requestedType: string,
    error: HttpException,
  ) {
    // An unrecognised type is client text and never reaches the audit record.
    const knownType = Object.hasOwn(COMMAND_STATE_PRECONDITIONS, requestedType)
      ? requestedType
      : 'UNKNOWN';
    const notFound = error instanceof NotFoundException;
    await this.auditSink.append({
      action: `DEPLOYMENT_COMMAND_${knownType}`,
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'DEPLOYMENT',
      targetId: deploymentId,
      ...(notFound ? {} : { targetOwnerUserId: userId }),
      outcome: 'REJECTED',
      reasonCode: commandRefusalReasonCode(error),
      metadataSafe: {
        commandType: knownType,
        deploymentId,
        reason: knownType === 'UNKNOWN' ? 'Unknown command type' : error.message,
      },
    });
  }

  private async admitOwnedCommand(
    userId: string,
    deploymentId: string,
    input: AdmitCommandInput,
    idempotencyKey?: string,
  ) {
    const dep = await this.fetchWithIncludes(deploymentId);
    if (!dep || dep.userId !== userId) {
      throw new NotFoundException('Deployment not found');
    }

    const allowedStates = Object.hasOwn(COMMAND_STATE_PRECONDITIONS, input.type)
      ? COMMAND_STATE_PRECONDITIONS[input.type]
      : undefined;
    if (!allowedStates) {
      throw new ForbiddenException(`Unknown command type: ${input.type}`);
    }

    if (!allowedStates.includes(dep.status as DeploymentStatus)) {
      throw new ConflictException(
        COMMAND_UNAVAILABLE_MESSAGE[input.type] ??
          `Command ${input.type} not allowed in deployment state ${dep.status}`,
      );
    }

    const activeCriticalIncidents = await this.prisma.riskIncident.count({
      where: {
        deploymentId,
        severity: 'CRITICAL',
        status: { in: ['OPEN', 'ACKNOWLEDGED'] },
      },
    });
    if (activeCriticalIncidents > 0) {
      const allowedCriticalCommands: ReadonlySet<string> = new Set([
        'STOP_EA',
        'DISABLE_AUTOMATED_TRADING',
        'TERMINATE_DEPLOYMENT',
        'CLOSE_ALL',
      ]);
      if (!allowedCriticalCommands.has(input.type)) {
        throw new ConflictException(
          `Cannot admit ${input.type}: deployment has active CRITICAL risk incidents`,
        );
      }
    }

    const activeHighIncidents = await this.prisma.riskIncident.count({
      where: {
        deploymentId,
        severity: 'HIGH',
        status: { in: ['OPEN', 'ACKNOWLEDGED'] },
      },
    });
    if (activeHighIncidents > 0) {
      const blockedHighCommands: ReadonlySet<string> = new Set([
        'START_EA',
        'ENABLE_AUTOMATED_TRADING',
      ]);
      if (blockedHighCommands.has(input.type)) {
        throw new ConflictException(
          `Cannot admit ${input.type}: deployment has active HIGH risk incidents`,
        );
      }
    }

    if (input.expectedVersion && dep.version !== input.expectedVersion) {
      throw new ConflictException(
        `Deployment version mismatch: expected ${input.expectedVersion}, current ${dep.version}`,
      );
    }

    if (input.type === 'START_EA' && Object.keys(input.parameters).length > 0) {
      throw new ForbiddenException('START_EA parameters are service-owned');
    }
    let commandPayload = input.parameters;
    if (input.type === 'START_EA') {
      commandPayload = await this.runtimeManifestPayload(deploymentId, dep.terminalInstanceId);
    }
    if (ACTIVATION_GATED_COMMANDS.has(input.type)) {
      await this.assertActivationReadiness(deploymentId, dep.terminalInstanceId);
    }

    if (idempotencyKey) {
      const existing = await this.prisma.deploymentCommand.findUnique({
        where: { idempotencyKeyHash: idempotencyKey },
      });
      if (existing) {
        if (existing.deploymentId !== deploymentId) {
          throw new ConflictException('Idempotency key reused for a different deployment');
        }
        return clientCommand(existing);
      }
    }

    const rawKey = idempotencyKey ?? `${input.type.toLowerCase()}-${deploymentId}-${Date.now()}`;

    const [command, outbox] = await this.prisma.$transaction(async (tx) => {
      const currentDep = await tx.deployment.findUnique({
        where: { id: deploymentId },
        select: { controlPlaneEpoch: true, safetyEpoch: true, version: true },
      });
      if (!currentDep) throw new NotFoundException('Deployment not found');

      let safetyEpoch = currentDep.safetyEpoch;
      if (SAFETY_COMMANDS.has(input.type)) {
        safetyEpoch = currentDep.safetyEpoch + 1;
        await tx.deployment.update({
          where: { id: deploymentId },
          data: { safetyEpoch, version: currentDep.version + 1 },
        });
      }

      const c = await tx.deploymentCommand.create({
        data: {
          deploymentId,
          commandType: input.type,
          terminalInstanceId: dep.terminalInstanceId,
          status: 'CREATED' as CommandStatus,
          payload: commandPayload as Prisma.InputJsonValue,
          payloadSchemaVersion: 1,
          controlPlaneEpoch: currentDep.controlPlaneEpoch,
          safetyEpoch,
          issuedAt: new Date(),
          expiresAt: new Date(Date.now() + 3600000),
          idempotencyScope: `${input.type}:${deploymentId}`,
          idempotencyKeyHash: rawKey,
          correlationId: crypto.randomUUID(),
        },
      });

      await tx.deploymentEvent.create({
        data: {
          deploymentId,
          commandId: c.id,
          eventType: 'COMMAND_CREATED',
          sourceType: 'USER',
          sourceId: userId,
          occurredAt: new Date(),
          correlationId: c.correlationId,
          safePayload: { commandType: input.type } as Prisma.InputJsonValue,
        },
      });

      const outbox = await tx.outboxMessage.create({
        data: commandOutboxData(c.id, deploymentId, input.type, ADMITTED_COMMAND_JOB_OPTIONS),
      });

      return [c, outbox] as const;
    });

    await this.publishOutbox(outbox);

    await this.auditSink.append({
      action: `DEPLOYMENT_COMMAND_${input.type}`,
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'DEPLOYMENT_COMMAND',
      targetId: command.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(command.correlationId ? { correlationId: command.correlationId } : {}),
      metadataSafe: {
        commandType: input.type,
        deploymentId,
      },
    });

    return clientCommand(command);
  }

  public async getCommands(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    const commands = await this.prisma.deploymentCommand.findMany({
      where: { deploymentId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return commands.map(clientCommand);
  }

  public async getCommand(userId: string, deploymentId: string, commandId: string) {
    await this.findById(userId, deploymentId);
    const cmd = await this.prisma.deploymentCommand.findUnique({
      where: { id: commandId },
    });
    if (!cmd || cmd.deploymentId !== deploymentId) {
      throw new NotFoundException('Command not found');
    }
    return clientCommand(cmd);
  }

  public async getEvents(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    return this.prisma.deploymentEvent.findMany({
      where: { deploymentId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  public async start(userId: string, deploymentId: string, idempotencyKey?: string) {
    return this.admitSimpleCommand(userId, deploymentId, 'START_EA', idempotencyKey);
  }

  public async stop(userId: string, deploymentId: string, idempotencyKey?: string) {
    return this.admitSimpleCommand(userId, deploymentId, 'STOP_EA', idempotencyKey);
  }

  public async terminate(userId: string, deploymentId: string, idempotencyKey?: string) {
    return this.admitSimpleCommand(userId, deploymentId, 'TERMINATE_DEPLOYMENT', idempotencyKey);
  }

  // Commands whose parameters are service-owned or empty. START_EA gets its
  // runtime-manifest binding from admitCommand, not from the client.
  private admitSimpleCommand(
    userId: string,
    deploymentId: string,
    commandType: AdmitCommandInput['type'],
    idempotencyKey?: string,
  ) {
    return this.admitCommand(
      userId,
      deploymentId,
      { type: commandType, parameters: {} },
      idempotencyKey,
    );
  }

  private async runtimeManifestPayload(
    deploymentId: string,
    terminalInstanceId: string | null,
  ): Promise<{
    runtimeManifestDigest: string;
    runtimeManifestGeneration: number;
  }> {
    if (!terminalInstanceId) {
      throw new ConflictException('Deployment has no assigned terminal instance');
    }
    const terminal = await this.prisma.terminalInstance.findFirst({
      where: {
        id: terminalInstanceId,
        deploymentId,
      },
      select: {
        runtimeManifestDigest: true,
        runtimeManifestGeneration: true,
      },
    });
    if (
      !terminal ||
      terminal.runtimeManifestDigest === null ||
      !RUNTIME_MANIFEST_DIGEST.test(terminal.runtimeManifestDigest) ||
      terminal.runtimeManifestGeneration === null ||
      !Number.isSafeInteger(terminal.runtimeManifestGeneration) ||
      terminal.runtimeManifestGeneration < 1
    ) {
      throw new ConflictException(
        'EA can start only after a trusted runtime manifest has been published',
      );
    }
    return {
      runtimeManifestDigest: terminal.runtimeManifestDigest,
      runtimeManifestGeneration: terminal.runtimeManifestGeneration,
    };
  }

  private async assertActivationReadiness(
    deploymentId: string,
    terminalInstanceId: string | null,
  ): Promise<never> {
    if (!terminalInstanceId) {
      throw new ConflictException('M7 activation gate: terminal assignment is missing');
    }
    const terminal = await this.prisma.terminalInstance.findFirst({
      where: { id: terminalInstanceId, deploymentId },
      select: {
        lastValidTelemetryAt: true,
        hostId: true,
        lastValidTelemetrySequence: true,
        lastValidTelemetryDigest: true,
        lastPassedRiskEvaluationAt: true,
        lastPassedRiskEvaluationId: true,
        lastPassedRiskSnapshotDigest: true,
        lastPassedRiskPolicyVersion: true,
        runtimeManifestDigest: true,
        lastSafetyEvidenceAt: true,
        lastSafetyEvidenceId: true,
        lastSafetyEvidenceSequence: true,
        lastSafetyTelemetryDigest: true,
        lastSafetyManifestDigest: true,
        lastSafetyEpoch: true,
        lastSafetyEvidenceStatus: true,
      },
    });
    if (
      !terminal ||
      terminal.lastValidTelemetryAt == null ||
      terminal.lastValidTelemetrySequence == null ||
      terminal.lastValidTelemetryDigest == null
    ) {
      throw new ConflictException('M7 activation gate: trusted telemetry is missing');
    }
    const ageMs = Date.now() - terminal.lastValidTelemetryAt.getTime();
    if (ageMs < -5_000 || ageMs > 15_000) {
      throw new ConflictException('M7 activation gate: trusted telemetry is stale');
    }
    const snapshot = await this.prisma.accountSnapshot.findUnique({
      where: {
        deploymentId_sequence: {
          deploymentId,
          sequence: terminal.lastValidTelemetrySequence,
        },
      },
      select: {
        terminalInstanceId: true,
        payloadDigest: true,
        connected: true,
        isDemo: true,
        accountMode: true,
      },
    });
    if (
      !snapshot ||
      snapshot.terminalInstanceId !== terminalInstanceId ||
      snapshot.payloadDigest !== terminal.lastValidTelemetryDigest ||
      !snapshot.connected ||
      !snapshot.isDemo ||
      snapshot.accountMode !== 'HEDGING'
    ) {
      throw new ConflictException('M7 activation gate: trusted telemetry binding is invalid');
    }

    const policy = await this.prisma.riskPolicy.findUnique({
      where: { deploymentId },
      select: { id: true, status: true, version: true },
    });
    if (!policy || policy.status !== 'ACTIVE') {
      throw new ConflictException('M7 activation gate: an active risk policy is missing');
    }
    if (
      terminal.lastPassedRiskEvaluationAt == null ||
      terminal.lastPassedRiskEvaluationId == null ||
      terminal.lastPassedRiskSnapshotDigest !== terminal.lastValidTelemetryDigest ||
      terminal.lastPassedRiskPolicyVersion !== policy.version ||
      Date.now() - terminal.lastPassedRiskEvaluationAt.getTime() > 15_000 ||
      Date.now() - terminal.lastPassedRiskEvaluationAt.getTime() < -5_000
    ) {
      throw new ConflictException('M7 activation gate: current trusted risk evidence is missing');
    }
    const evaluation = await this.prisma.riskEvaluation.findUnique({
      where: { id: terminal.lastPassedRiskEvaluationId },
      select: {
        deploymentId: true,
        policyId: true,
        policyVersion: true,
        snapshotPayloadDigest: true,
        inputTrusted: true,
        passed: true,
        isStale: true,
      },
    });
    if (
      !evaluation ||
      evaluation.deploymentId !== deploymentId ||
      evaluation.policyId !== policy.id ||
      evaluation.policyVersion !== policy.version ||
      evaluation.snapshotPayloadDigest !== terminal.lastValidTelemetryDigest ||
      !evaluation.inputTrusted ||
      !evaluation.passed ||
      evaluation.isStale
    ) {
      throw new ConflictException('M7 activation gate: trusted risk evidence is invalid');
    }
    const blockingIncidents = await this.prisma.riskIncident.count({
      where: {
        deploymentId,
        severity: { in: ['HIGH', 'CRITICAL'] },
        status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] },
      },
    });
    if (blockingIncidents > 0) {
      throw new ConflictException('M7 activation gate: blocking risk incidents remain active');
    }

    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      select: { safetyEpoch: true, accountId: true },
    });
    if (
      !deployment ||
      terminal.lastSafetyEvidenceAt == null ||
      terminal.lastSafetyEvidenceId == null ||
      terminal.lastSafetyEvidenceSequence == null ||
      terminal.lastSafetyTelemetryDigest !== terminal.lastValidTelemetryDigest ||
      terminal.lastSafetyManifestDigest !== terminal.runtimeManifestDigest ||
      terminal.lastSafetyEpoch !== deployment.safetyEpoch ||
      terminal.lastSafetyEvidenceStatus !== 'HEALTHY' ||
      Date.now() - terminal.lastSafetyEvidenceAt.getTime() > 15_000 ||
      Date.now() - terminal.lastSafetyEvidenceAt.getTime() < -5_000
    ) {
      throw new ConflictException(
        'M7 activation gate: current independent safety evidence is missing',
      );
    }
    const safetyEvidence = await this.prisma.safetyGuardEvidence.findUnique({
      where: { id: terminal.lastSafetyEvidenceId },
      select: {
        hostId: true,
        terminalInstanceId: true,
        deploymentId: true,
        runtimeManifestDigest: true,
        safetyEpoch: true,
        telemetrySequence: true,
        telemetryDigest: true,
        evidenceSequence: true,
        guardStatus: true,
        runtimeState: true,
        automatedTradingDisabled: true,
        reasonCode: true,
        validUntil: true,
      },
    });
    if (
      !safetyEvidence ||
      safetyEvidence.hostId !== terminal.hostId ||
      safetyEvidence.terminalInstanceId !== terminalInstanceId ||
      safetyEvidence.deploymentId !== deploymentId ||
      safetyEvidence.runtimeManifestDigest !== terminal.runtimeManifestDigest ||
      safetyEvidence.safetyEpoch !== deployment.safetyEpoch ||
      safetyEvidence.telemetrySequence !== terminal.lastValidTelemetrySequence ||
      safetyEvidence.telemetryDigest !== terminal.lastValidTelemetryDigest ||
      safetyEvidence.evidenceSequence !== terminal.lastSafetyEvidenceSequence ||
      safetyEvidence.guardStatus !== 'HEALTHY' ||
      safetyEvidence.runtimeState !== 'STOPPED' ||
      !safetyEvidence.automatedTradingDisabled ||
      safetyEvidence.reasonCode !== 'LEASE_CURRENT_SAFE_STOPPED' ||
      safetyEvidence.validUntil.getTime() <= Date.now()
    ) {
      throw new ConflictException('M7 activation gate: independent safety evidence is invalid');
    }

    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: deployment.accountId },
      select: {
        status: true,
        verificationStatus: true,
        verifiedTradeMode: true,
        verifiedAccountMode: true,
        assignedTerminalAttestationDigest: true,
        independentAttestationDigest: true,
        verifiedAt: true,
      },
    });
    if (
      !account ||
      account.status !== 'ACTIVE' ||
      account.verificationStatus !== 'VERIFIED_DEMO' ||
      account.verifiedTradeMode !== 'DEMO' ||
      account.verifiedAccountMode !== 'HEDGING' ||
      account.assignedTerminalAttestationDigest === null ||
      account.independentAttestationDigest === null ||
      account.verifiedAt === null
    ) {
      throw new ConflictException(
        'M7 activation gate: independently verified Deriv demo evidence is missing',
      );
    }
    const demoVerification = await this.prisma.demoVerificationChallenge.findFirst({
      where: {
        accountId: deployment.accountId,
        deploymentId,
        terminalInstanceId,
        status: 'VERIFIED',
        completedAt: { gte: new Date(Date.now() - 30_000) },
      },
      include: { attestations: true },
      orderBy: { completedAt: 'desc' },
    });
    const assignedAttestation = demoVerification?.attestations.find(
      (attestation) => attestation.sourceType === 'ASSIGNED_TERMINAL',
    );
    const independentAttestation = demoVerification?.attestations.find(
      (attestation) => attestation.sourceType === 'INDEPENDENT_VERIFIER',
    );
    if (
      !demoVerification ||
      demoVerification.attestations.length !== 2 ||
      !assignedAttestation ||
      !independentAttestation ||
      assignedAttestation.sourceId !== terminalInstanceId ||
      assignedAttestation.sourceHostId !== terminal.hostId ||
      independentAttestation.sourceId !== process.env['INDEPENDENT_DEMO_VERIFIER_ID'] ||
      independentAttestation.sourceHostId !== process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'] ||
      independentAttestation.sourceHostId === assignedAttestation.sourceHostId ||
      assignedAttestation.payloadDigest !== account.assignedTerminalAttestationDigest ||
      independentAttestation.payloadDigest !== account.independentAttestationDigest ||
      assignedAttestation.environmentType !== 'DEMO' ||
      independentAttestation.environmentType !== 'DEMO' ||
      assignedAttestation.tradeMode !== 'DEMO' ||
      independentAttestation.tradeMode !== 'DEMO' ||
      assignedAttestation.accountMode !== 'HEDGING' ||
      independentAttestation.accountMode !== 'HEDGING' ||
      !assignedAttestation.connected ||
      !independentAttestation.connected ||
      assignedAttestation.accountLoginDigest !== independentAttestation.accountLoginDigest ||
      assignedAttestation.serverName !== independentAttestation.serverName ||
      assignedAttestation.brokerName !== independentAttestation.brokerName ||
      assignedAttestation.currency !== independentAttestation.currency ||
      assignedAttestation.telemetrySequence !== demoVerification.telemetrySequence ||
      independentAttestation.telemetrySequence !== demoVerification.telemetrySequence ||
      assignedAttestation.telemetryDigest !== demoVerification.telemetryDigest ||
      independentAttestation.telemetryDigest !== demoVerification.telemetryDigest ||
      assignedAttestation.validUntil.getTime() <= Date.now() ||
      independentAttestation.validUntil.getTime() <= Date.now()
    ) {
      throw new ConflictException(
        'M7 activation gate: independent Deriv demo evidence is invalid or stale',
      );
    }

    throw new ConflictException('M7 activation gate: release evidence is not yet approved');
  }

  public async getAccountSnapshots(userId: string, deploymentId: string, limit = 20) {
    await this.findById(userId, deploymentId);
    return this.prisma.accountSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestAccountSnapshot(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    return this.prisma.accountSnapshot.findFirst({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
    });
  }

  public async getPositions(userId: string, deploymentId: string, limit = 50) {
    await this.findById(userId, deploymentId);
    return this.prisma.positionSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestPositions(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    const latest = await this.prisma.accountSnapshot.findFirst({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      select: { sequence: true },
    });
    if (!latest) return [];
    return this.prisma.positionSnapshot.findMany({
      where: { deploymentId, sequence: latest.sequence },
    });
  }

  public async getOrderSnapshots(userId: string, deploymentId: string, limit = 50) {
    await this.findById(userId, deploymentId);
    return this.prisma.orderSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestOrders(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    const latest = await this.prisma.accountSnapshot.findFirst({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      select: { sequence: true },
    });
    if (!latest) return [];
    return this.prisma.orderSnapshot.findMany({
      where: { deploymentId, sequence: latest.sequence },
    });
  }

  public async getDealSnapshots(userId: string, deploymentId: string, limit = 50) {
    await this.findById(userId, deploymentId);
    return this.prisma.dealSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestDeals(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    const latest = await this.prisma.accountSnapshot.findFirst({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      select: { sequence: true },
    });
    if (!latest) return [];
    return this.prisma.dealSnapshot.findMany({
      where: { deploymentId, sequence: latest.sequence },
    });
  }

  public async getOrders(userId: string, deploymentId: string) {
    return this.getOrderSnapshots(userId, deploymentId);
  }

  public async getTradeHistory(userId: string, deploymentId: string) {
    return this.getDealSnapshots(userId, deploymentId);
  }

  public async getRiskIncidents(userId: string, deploymentId: string, limit = 50) {
    await this.findById(userId, deploymentId);
    return this.prisma.riskIncident.findMany({
      where: { deploymentId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { actions: true },
    });
  }

  public async getRiskIncident(userId: string, deploymentId: string, incidentId: string) {
    await this.findById(userId, deploymentId);
    const incident = await this.prisma.riskIncident.findUnique({
      where: { id: incidentId },
      include: { actions: true },
    });
    if (!incident || incident.deploymentId !== deploymentId) {
      throw new NotFoundException('Risk incident not found');
    }
    return incident;
  }

  public async getRiskPolicy(userId: string, deploymentId: string) {
    await this.findById(userId, deploymentId);
    const policy = await this.prisma.riskPolicy.findUnique({
      where: { deploymentId },
      include: { evaluations: { orderBy: { evaluatedAt: 'desc' }, take: 1 } },
    });
    if (!policy) {
      throw new NotFoundException('Risk policy not found for deployment');
    }
    return policy;
  }

  public async createRiskPolicy(
    userId: string,
    deploymentId: string,
    input: CreateRiskPolicyInput,
  ) {
    await this.findById(userId, deploymentId);
    const existing = await this.prisma.riskPolicy.findUnique({ where: { deploymentId } });
    if (existing) {
      throw new ConflictException('Risk policy already exists for this deployment');
    }
    const policy = await this.prisma.$transaction(async (tx) => {
      const created = await tx.riskPolicy.create({
        data: {
          deploymentId,
          currency: input.currency ?? null,
          maxDailyLoss: input.maxDailyLoss ?? null,
          maxAccountDrawdown: input.maxAccountDrawdown ?? null,
          maxTotalOpenVolume: input.maxTotalOpenVolume ?? null,
          maxPositionCount: input.maxPositionCount ?? null,
          maxPendingOrderCount: input.maxPendingOrderCount ?? null,
          maxPendingOrderVolume: input.maxPendingOrderVolume ?? null,
          equityFloor: input.equityFloor ?? null,
          marginLevelFloor: input.marginLevelFloor ?? null,
          allowedSymbols: input.allowedSymbols ?? [],
          terminalOfflineThreshold: input.terminalOfflineThreshold ?? 15,
          evaluationIntervalSec: input.evaluationIntervalSec ?? 5,
        },
      });
      await tx.deployment.update({
        where: { id: deploymentId },
        data: { riskPolicyId: created.id },
      });
      return created;
    });
    await this.auditSink.append({
      action: 'RISK_POLICY_CREATED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'RISK_POLICY',
      targetId: policy.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      metadataSafe: { deploymentId },
    });
    return policy;
  }

  public async updateRiskPolicy(
    userId: string,
    deploymentId: string,
    input: UpdateRiskPolicyInput,
  ) {
    const deployment = await this.findById(userId, deploymentId);
    const existing = await this.prisma.riskPolicy.findUnique({ where: { deploymentId } });
    if (!existing) {
      throw new NotFoundException('Risk policy not found for deployment');
    }
    if (input.status === 'PAUSED' && deployment.status === 'RUNNING') {
      throw new ConflictException('An active risk policy cannot be paused while an EA is running');
    }
    const policy = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.riskPolicy.update({
        where: { deploymentId },
        data: {
          ...(input.maxDailyLoss !== undefined ? { maxDailyLoss: input.maxDailyLoss } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(input.maxAccountDrawdown !== undefined
            ? { maxAccountDrawdown: input.maxAccountDrawdown }
            : {}),
          ...(input.maxTotalOpenVolume !== undefined
            ? { maxTotalOpenVolume: input.maxTotalOpenVolume }
            : {}),
          ...(input.maxPositionCount !== undefined
            ? { maxPositionCount: input.maxPositionCount }
            : {}),
          ...(input.maxPendingOrderCount !== undefined
            ? { maxPendingOrderCount: input.maxPendingOrderCount }
            : {}),
          ...(input.maxPendingOrderVolume !== undefined
            ? { maxPendingOrderVolume: input.maxPendingOrderVolume }
            : {}),
          ...(input.equityFloor !== undefined ? { equityFloor: input.equityFloor } : {}),
          ...(input.marginLevelFloor !== undefined
            ? { marginLevelFloor: input.marginLevelFloor }
            : {}),
          ...(input.allowedSymbols !== undefined ? { allowedSymbols: input.allowedSymbols } : {}),
          ...(input.terminalOfflineThreshold !== undefined
            ? { terminalOfflineThreshold: input.terminalOfflineThreshold }
            : {}),
          ...(input.evaluationIntervalSec !== undefined
            ? { evaluationIntervalSec: input.evaluationIntervalSec }
            : {}),
          ...(input.status !== undefined ? { status: input.status as RiskPolicyStatus } : {}),
          version: { increment: 1 },
        },
      });
      await tx.terminalInstance.updateMany({
        where: { deploymentId },
        data: {
          lastPassedRiskEvaluationAt: null,
          lastPassedRiskEvaluationId: null,
          lastPassedRiskSnapshotDigest: null,
          lastPassedRiskPolicyVersion: null,
        },
      });
      return updated;
    });
    await this.auditSink.append({
      action: 'RISK_POLICY_UPDATED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'RISK_POLICY',
      targetId: policy.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      metadataSafe: { deploymentId },
    });
    return policy;
  }

  public async getLogs(userId: string, deploymentId: string) {
    const dep = await this.findById(userId, deploymentId);
    const snapshot = dep.latestSnapshot;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return [];
    }
    const logs = (snapshot as Record<string, unknown>)['logs'];
    return Array.isArray(logs) ? logs : [];
  }

  public async getDeploymentState(userId: string, deploymentId: string) {
    const dep = await this.findById(userId, deploymentId);
    return {
      status: dep.status,
      terminalStatus: dep.terminalStatus,
      eaStatus: dep.eaStatus,
      lastError: dep.lastError,
      latestSnapshot: dep.latestSnapshot,
    };
  }

  public async restartTerminal(userId: string, deploymentId: string, idempotencyKey?: string) {
    return this.admitSimpleCommand(userId, deploymentId, 'RESTART_TERMINAL', idempotencyKey);
  }

  public async disableAutomatedTrading(
    userId: string,
    deploymentId: string,
    idempotencyKey?: string,
  ) {
    return this.admitSimpleCommand(
      userId,
      deploymentId,
      'DISABLE_AUTOMATED_TRADING',
      idempotencyKey,
    );
  }

  public async closePosition(
    userId: string,
    deploymentId: string,
    positionId: string,
    idempotencyKey?: string,
  ) {
    // Activation-gated, so the position is never reached today. The stable
    // identifier this command must carry gets built to the CLOSE_POSITION
    // parameter contract when that gate opens; it is not echoed from the path.
    void positionId;
    return this.admitSimpleCommand(userId, deploymentId, 'CLOSE_POSITION', idempotencyKey);
  }

  public async closeAllPositions(userId: string, deploymentId: string, idempotencyKey?: string) {
    return this.admitSimpleCommand(userId, deploymentId, 'CLOSE_ALL', idempotencyKey);
  }
}
