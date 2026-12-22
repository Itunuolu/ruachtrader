import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  PrismaClient,
  Prisma,
  HostStatus,
  TerminalStatus,
  CommandStatus,
  DeploymentStatus,
} from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import {
  RT_COMMAND_SCHEMA_VERSION,
  RT_COMMAND_SIGNATURE_ALGORITHM,
  RT_COMMAND_SIGNING_KEY_ID,
  computeRtCommandPayloadDigest,
  extractRtCommandManifestDigest,
} from '@ruach/contracts';
import { DI_TOKENS } from '../common/di-tokens.js';
import { CredentialAccessService } from '../trading-accounts/credential-access.service.js';
import type {
  RegisterHostInput,
  HeartbeatInput,
  CommandResultInput,
  SnapshotInput,
  SafetyEvidenceEnvelope,
  SafetyReconciliationEnvelope,
  TrustedSnapshotEnvelope,
} from './dto/terminal.dto.js';
import {
  issueSafetyReconciliationAuthorization,
  issueSafetyLease,
  SafetyEvidenceVerificationError,
  verifySafetyEvidenceEnvelope,
} from './safety-evidence.js';
import {
  TrustedTelemetryVerificationError,
  verifyTrustedSnapshotEnvelope,
} from './trusted-telemetry.js';

const COMMAND_SIGNATURE = /^[0-9a-f]{64}$/;
const RUNTIME_MANIFEST_DIGEST = /^[0-9a-f]{64}$/;
const TRUSTED_TELEMETRY_MAX_AGE_MS = 15_000;
const TRUSTED_TELEMETRY_MAX_FUTURE_SKEW_MS = 5_000;
const SAFETY_EVIDENCE_MAX_AGE_MS = 15_000;
const SAFETY_RECONCILIATION_AUTHORIZATION_LIFETIME_MS = 15_000;

interface RuntimeManifestBinding {
  readonly digest: string;
  readonly generation: number;
}

function runtimeManifestBinding(
  output: Record<string, unknown> | undefined,
): RuntimeManifestBinding | null {
  const digest = output?.['runtimeManifestDigest'];
  const generation = output?.['runtimeManifestGeneration'];
  if (
    typeof digest !== 'string' ||
    !RUNTIME_MANIFEST_DIGEST.test(digest) ||
    typeof generation !== 'number' ||
    !Number.isSafeInteger(generation) ||
    generation < 1
  ) {
    return null;
  }
  return { digest, generation };
}

interface SignedCommandSource {
  readonly id: string;
  readonly commandType: string;
  readonly deploymentId: string;
  readonly terminalInstanceId: string | null;
  readonly issuedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly payload: unknown;
  readonly signature: string | null;
  readonly signatureAlgorithm: string | null;
  readonly signingKeyId: string | null;
  readonly nonce: string | null;
  readonly controlPlaneEpoch: number;
  readonly safetyEpoch: number;
  readonly idempotencyKeyHash: string | null;
}

function serializeSignedCommand(command: SignedCommandSource, terminalInstanceId: string) {
  if (
    command.terminalInstanceId !== terminalInstanceId ||
    command.issuedAt === null ||
    command.expiresAt === null ||
    command.signatureAlgorithm !== RT_COMMAND_SIGNATURE_ALGORITHM ||
    command.signingKeyId !== RT_COMMAND_SIGNING_KEY_ID ||
    command.nonce === null ||
    command.signature === null ||
    !COMMAND_SIGNATURE.test(command.signature)
  ) {
    throw new Error('Queued command is missing a valid signed envelope');
  }
  const payload = (command.payload as Record<string, unknown> | null) ?? {};
  return {
    schema_version: RT_COMMAND_SCHEMA_VERSION,
    command_id: command.id,
    command_type: command.commandType,
    deployment_id: command.deploymentId,
    terminal_id: terminalInstanceId,
    issued_at_ms: command.issuedAt.getTime(),
    expires_at_ms: command.expiresAt.getTime(),
    payload,
    payload_digest: computeRtCommandPayloadDigest(payload),
    manifest_digest: extractRtCommandManifestDigest(payload),
    control_plane_epoch: command.controlPlaneEpoch,
    safety_epoch: command.safetyEpoch,
    nonce: command.nonce,
    idempotency_key: command.idempotencyKeyHash,
    signature_algorithm: command.signatureAlgorithm,
    signing_key_id: command.signingKeyId,
    signature: command.signature,
  };
}

/**
 * What a terminal must have observed before a safety command may count as
 * succeeded. A success moves the command's risk actions to EXECUTED, so a
 * bare "completed" is not enough: the result has to carry the facts that
 * only MT5 can supply. Returns the failure reason, or null when satisfied.
 */
function missingSafetyEvidence(
  commandType: string,
  output: Record<string, unknown> | undefined,
): string | null {
  if (commandType === 'DISABLE_AUTOMATED_TRADING' && output?.['automatedTrading'] !== false) {
    return 'Terminal did not confirm that automated trading is disabled';
  }
  if (
    commandType === 'STOP_EA' &&
    (output?.['automatedTrading'] !== false || output?.['orders'] !== 0)
  ) {
    return 'Terminal did not confirm that the EA is stopped with no pending order';
  }
  return null;
}

@Injectable()
export class TerminalService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    private readonly credentialAccessService: CredentialAccessService,
  ) {}

  public async registerHost(input: RegisterHostInput) {
    const existing = await this.prisma.terminalHost.findUnique({
      where: { agentId: input.agentId },
    });
    if (existing) {
      const updated = await this.prisma.terminalHost.update({
        where: { id: existing.id },
        data: {
          hostname: input.hostname,
          agentVersion: input.agentVersion,
          status: 'ONLINE' as HostStatus,
          lastSeenAt: new Date(),
        },
      });
      const instance = await this.prisma.terminalInstance.findFirst({
        where: { hostId: updated.id },
      });
      return { host: updated, instanceId: instance?.id ?? null };
    }

    const host = await this.prisma.terminalHost.create({
      data: {
        hostname: input.hostname,
        agentVersion: input.agentVersion,
        agentId: input.agentId,
        status: 'ONLINE' as HostStatus,
        lastSeenAt: new Date(),
      },
    });

    const instance = await this.prisma.terminalInstance.create({
      data: {
        hostId: host.id,
        status: 'ONLINE' as TerminalStatus,
        lastSeenAt: new Date(),
      },
    });

    await this.auditSink.append({
      action: 'TERMINAL_HOST_REGISTERED',
      actorType: 'MACHINE',
      actorMachineId: input.agentId,
      targetType: 'TERMINAL_HOST',
      targetId: host.id,
      outcome: 'SUCCEEDED',
    });

    return { host, instanceId: instance.id };
  }

  public async processHeartbeat(input: HeartbeatInput) {
    const instance = await this.prisma.terminalInstance.findUnique({
      where: { id: input.instanceId },
      include: { host: true },
    });
    if (!instance) throw new NotFoundException('Terminal instance not found');

    await this.prisma.terminalHeartbeat.create({
      data: {
        instanceId: input.instanceId,
        status: input.status,
        connected: input.connected,
        isDemo: input.isDemo,
        tradeAllowed: input.tradeAllowed,
        automatedTrading: input.automatedTrading,
        cpuUsage: input.cpuUsage ?? null,
        memoryUsage: input.memoryUsage ?? null,
        diskUsage: input.diskUsage ?? null,
        payload: input.payload as Prisma.InputJsonValue,
      },
    });

    await this.prisma.terminalInstance.update({
      where: { id: input.instanceId },
      data: { lastSeenAt: new Date(), status: 'ONLINE' as TerminalStatus },
    });

    await this.prisma.terminalHost.update({
      where: { id: instance.hostId },
      data: { lastSeenAt: new Date(), status: 'ONLINE' as HostStatus },
    });
  }

  public async pollCommands(hostId: string, instanceId?: string) {
    const host = await this.prisma.terminalHost.findUnique({
      where: { id: hostId },
    });
    if (!host) throw new NotFoundException('Host not found');

    const whereClause = instanceId ? { hostId, id: instanceId } : { hostId };

    const instances = await this.prisma.terminalInstance.findMany({
      where: whereClause,
      include: {
        deployments: {
          include: {
            commands: {
              where: {
                status: 'QUEUED' as CommandStatus,
                expiresAt: { gt: new Date() },
              },
            },
          },
        },
      },
    });

    const pendingCommands: ReturnType<typeof serializeSignedCommand>[] = [];

    for (const inst of instances) {
      for (const dep of inst.deployments) {
        for (const cmd of dep.commands) {
          if (
            cmd.controlPlaneEpoch !== dep.controlPlaneEpoch ||
            cmd.safetyEpoch !== dep.safetyEpoch
          ) {
            await this.prisma.deploymentCommand.update({
              where: { id: cmd.id },
              data: {
                status: 'EXPIRED' as CommandStatus,
                errorMessage: 'Epoch mismatch',
              },
            });
            continue;
          }
          const claimed = await this.prisma.deploymentCommand.updateMany({
            where: { id: cmd.id, status: 'QUEUED' as CommandStatus },
            data: {
              status: 'CLAIMED' as CommandStatus,
              claimOwnerId: inst.id,
              claimLeaseExpiresAt: new Date(Date.now() + 120_000),
              claimedAt: new Date(),
            },
          });
          if (claimed.count === 1) {
            pendingCommands.push(serializeSignedCommand(cmd, inst.id));
          }
        }
      }
    }

    return { commands: pendingCommands };
  }

  public async claimCommand(hostId: string, instanceId: string) {
    const CLAIM_LEASE_MS = 120_000;

    const command = await this.prisma.deploymentCommand.findFirst({
      where: {
        status: 'QUEUED' as CommandStatus,
        deployment: { terminalInstance: { id: instanceId, hostId } },
        expiresAt: { gt: new Date() },
      },
      include: {
        deployment: { select: { controlPlaneEpoch: true, safetyEpoch: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!command) {
      return { claimed: false };
    }

    if (command.commandType === 'INSTALL_EA') {
      const provision = await this.prisma.deploymentCommand.findFirst({
        where: {
          deploymentId: command.deploymentId,
          commandType: 'PROVISION',
        },
        orderBy: { createdAt: 'desc' },
        select: { status: true },
      });
      if (!provision || provision.status !== ('SUCCEEDED' as CommandStatus)) {
        if (provision && ['FAILED', 'EXPIRED', 'CANCELLED'].includes(provision.status)) {
          await this.prisma.deploymentCommand.update({
            where: { id: command.id },
            data: {
              status: 'CANCELLED' as CommandStatus,
              errorMessage: 'Demo account provisioning did not succeed',
            },
          });
        }
        return { claimed: false };
      }
    }

    if (
      command.controlPlaneEpoch !== command.deployment.controlPlaneEpoch ||
      command.safetyEpoch !== command.deployment.safetyEpoch
    ) {
      await this.prisma.deploymentCommand.update({
        where: { id: command.id },
        data: { status: 'EXPIRED' as CommandStatus, errorMessage: 'Epoch mismatch' },
      });
      return { claimed: false };
    }

    const now = new Date();
    const result = await this.prisma.deploymentCommand.updateMany({
      where: { id: command.id, status: 'QUEUED' as CommandStatus },
      data: {
        status: 'CLAIMED' as CommandStatus,
        claimOwnerId: instanceId,
        claimLeaseExpiresAt: new Date(now.getTime() + CLAIM_LEASE_MS),
        claimedAt: now,
      },
    });

    if (result.count === 0) {
      return { claimed: false };
    }

    const claimed = await this.prisma.deploymentCommand.findUnique({
      where: { id: command.id },
    });

    if (!claimed) {
      return { claimed: false };
    }
    return {
      claimed: true,
      command: serializeSignedCommand(claimed, instanceId),
    };
  }

  public async reportResult(commandId: string, input: CommandResultInput) {
    const command = await this.prisma.deploymentCommand.findUnique({
      where: { id: commandId },
    });
    if (!command) throw new NotFoundException('Command not found');

    const statusMap: Record<string, CommandStatus> = {
      completed: 'SUCCEEDED',
      failed: 'FAILED',
      expired: 'EXPIRED',
      executing: 'EXECUTING',
      outcome_unknown: 'OUTCOME_UNKNOWN',
    };

    let newStatus = statusMap[input.status] ?? 'FAILED';
    let normalizedErrorMessage = input.errorMessage;
    let publishedManifest: RuntimeManifestBinding | null = null;
    if (
      command.commandType === 'PROVISION' &&
      newStatus === 'SUCCEEDED' &&
      (input.output?.['connected'] !== true || input.output?.['isDemo'] !== true)
    ) {
      newStatus = 'FAILED';
      normalizedErrorMessage = 'Terminal did not provide a verified demo connection result';
    }
    if (command.commandType === 'INSTALL_EA' && newStatus === 'SUCCEEDED') {
      publishedManifest = runtimeManifestBinding(input.output);
      if (publishedManifest === null || command.terminalInstanceId === null) {
        newStatus = 'FAILED';
        normalizedErrorMessage = 'Terminal did not provide a valid trusted runtime manifest result';
      }
    }
    const missingEvidence =
      newStatus === 'SUCCEEDED' ? missingSafetyEvidence(command.commandType, input.output) : null;
    if (missingEvidence !== null) {
      newStatus = 'FAILED';
      normalizedErrorMessage = missingEvidence;
    }
    const isFinal = newStatus === 'SUCCEEDED' || newStatus === 'FAILED' || newStatus === 'EXPIRED';

    const updateData: Record<string, unknown> = {
      status: newStatus,
      ...(input.output ? { result: input.output as Prisma.InputJsonValue } : {}),
      ...(normalizedErrorMessage ? { errorMessage: normalizedErrorMessage } : {}),
    };

    if (newStatus === 'EXECUTING') {
      updateData['executingAt'] = new Date();
    } else if (newStatus === 'OUTCOME_UNKNOWN') {
      updateData['outcomeUnknownAt'] = new Date();
    } else if (isFinal) {
      updateData['completedAt'] = new Date();
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.deploymentCommand.update({
        where: { id: commandId },
        data: updateData,
      });
      if (isFinal) {
        await tx.riskAction.updateMany({
          where: { targetId: commandId, status: 'PENDING' },
          data:
            newStatus === 'SUCCEEDED'
              ? {
                  status: 'EXECUTED',
                  executedAt: new Date(),
                  result: (input.output ?? { commandStatus: 'completed' }) as Prisma.InputJsonValue,
                  errorMessage: null,
                }
              : {
                  status: 'FAILED',
                  executedAt: new Date(),
                  errorMessage: normalizedErrorMessage ?? 'Safety command was not confirmed',
                },
        });
      }

      if (command.commandType === 'PROVISION') {
        if (newStatus === 'SUCCEEDED') {
          const dep = await tx.deployment.findUnique({
            where: { id: command.deploymentId },
            select: { accountId: true },
          });
          if (dep) {
            await tx.tradingAccount.update({
              where: { id: dep.accountId },
              data: { status: 'ACTIVE' },
            });
          }
        } else if (isFinal) {
          const dep = await tx.deployment.findUnique({
            where: { id: command.deploymentId },
            select: { accountId: true },
          });
          if (dep) {
            await tx.tradingAccount.update({
              where: { id: dep.accountId },
              data: { status: 'ERROR' },
            });
            await tx.deployment.update({
              where: { id: command.deploymentId },
              data: {
                status: 'FAILED' as DeploymentStatus,
                lastError: normalizedErrorMessage ?? 'Demo account verification failed',
              },
            });
          }
        }
      } else if (command.commandType === 'INSTALL_EA' && isFinal) {
        if (newStatus === 'SUCCEEDED' && publishedManifest !== null) {
          if (command.terminalInstanceId === null) {
            throw new Error('Runtime manifest command target is unavailable');
          }
          const manifestUpdate = await tx.terminalInstance.updateMany({
            where: {
              id: command.terminalInstanceId,
              deploymentId: command.deploymentId,
              OR: [
                {
                  runtimeManifestDigest: null,
                  runtimeManifestGeneration: null,
                },
                {
                  runtimeManifestGeneration: {
                    lt: publishedManifest.generation,
                  },
                },
                {
                  runtimeManifestDigest: publishedManifest.digest,
                  runtimeManifestGeneration: publishedManifest.generation,
                },
              ],
            },
            data: {
              runtimeManifestDigest: publishedManifest.digest,
              runtimeManifestGeneration: publishedManifest.generation,
            },
          });
          if (manifestUpdate.count !== 1) {
            throw new Error('Runtime manifest target binding changed during result processing');
          }
        }
        await tx.deployment.update({
          where: { id: command.deploymentId },
          data:
            newStatus === 'SUCCEEDED'
              ? { status: 'STOPPED' as DeploymentStatus, lastError: null }
              : {
                  status: 'FAILED' as DeploymentStatus,
                  lastError: normalizedErrorMessage ?? 'EA installation failed',
                },
        });
      } else if (command.commandType === 'START_EA' && isFinal) {
        await tx.deployment.updateMany({
          where: {
            id: command.deploymentId,
            status: { not: 'QUARANTINED' as DeploymentStatus },
          },
          data:
            newStatus === 'SUCCEEDED'
              ? { status: 'RUNNING' as DeploymentStatus, lastError: null }
              : {
                  status: 'STOPPED' as DeploymentStatus,
                  lastError: normalizedErrorMessage ?? 'EA start was not confirmed',
                },
        });
      } else if (command.commandType === 'STOP_EA' && newStatus === 'SUCCEEDED') {
        await tx.deployment.updateMany({
          where: {
            id: command.deploymentId,
            status: { not: 'QUARANTINED' as DeploymentStatus },
          },
          data: { status: 'STOPPED' as DeploymentStatus, lastError: null },
        });
      } else if (command.commandType === 'TERMINATE_DEPLOYMENT' && newStatus === 'SUCCEEDED') {
        await tx.deployment.update({
          where: { id: command.deploymentId },
          data: { status: 'TERMINATED' as DeploymentStatus, lastError: null },
        });
      }
    });

    await this.auditSink.append({
      action: `DEPLOYMENT_COMMAND_${newStatus}`,
      actorType: 'MACHINE',
      targetType: 'DEPLOYMENT_COMMAND',
      targetId: commandId,
      outcome: newStatus === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED',
      metadataSafe: {
        commandType: command.commandType,
        deploymentId: command.deploymentId,
        hasError: normalizedErrorMessage !== undefined,
        ...(publishedManifest ? { runtimeManifestDigest: publishedManifest.digest } : {}),
      },
    });
  }

  public async receiveSnapshot(input: SnapshotInput) {
    const dep = await this.prisma.deployment.findUnique({
      where: { id: input.deploymentId },
    });
    if (!dep) throw new NotFoundException('Deployment not found');

    const capturedAt = new Date(input.capturedAt);
    const toDecimal = (v?: string) => v ?? null;

    await this.prisma.$transaction(async (tx) => {
      await tx.accountSnapshot.create({
        data: {
          deploymentId: input.deploymentId,
          sequence: input.sequence,
          balance: toDecimal(input.account.balance),
          equity: toDecimal(input.account.equity),
          margin: toDecimal(input.account.margin),
          marginLevel: toDecimal(input.account.marginLevel),
          freeMargin: toDecimal(input.account.freeMargin),
          dailyLoss: toDecimal(input.account.dailyLoss),
          dailyProfit: toDecimal(input.account.dailyProfit),
          currentDrawdown: toDecimal(input.account.currentDrawdown),
          totalOpenVolume: toDecimal(input.account.totalOpenVolume),
          positionCount: input.account.positionCount ?? null,
          pendingOrderCount: input.account.pendingOrderCount ?? null,
          isDemo: input.isDemo,
          capturedAt,
        },
      });

      if (input.positions.length > 0) {
        await tx.positionSnapshot.createMany({
          data: input.positions.map((p) => ({
            deploymentId: input.deploymentId,
            sequence: input.sequence,
            symbol: p.symbol,
            volume: p.volume,
            priceOpen: p.priceOpen,
            priceCurrent: p.priceCurrent ?? null,
            profit: p.profit ?? null,
            swap: p.swap ?? null,
            type: p.type,
            comment: p.comment ?? null,
            magic: p.magic ?? null,
            ticket: p.ticket ?? null,
            capturedAt,
          })),
        });
      }

      if (input.orders.length > 0) {
        await tx.orderSnapshot.createMany({
          data: input.orders.map((o) => ({
            deploymentId: input.deploymentId,
            sequence: input.sequence,
            symbol: o.symbol,
            volume: o.volume,
            priceOpen: o.priceOpen,
            priceCurrent: o.priceCurrent ?? null,
            stopLoss: o.stopLoss ?? null,
            takeProfit: o.takeProfit ?? null,
            type: o.type,
            comment: o.comment ?? null,
            magic: o.magic ?? null,
            ticket: o.ticket ?? null,
            expiration: o.expiration ? new Date(o.expiration) : null,
            capturedAt,
          })),
        });
      }

      if (input.deals.length > 0) {
        await tx.dealSnapshot.createMany({
          data: input.deals.map((d) => ({
            deploymentId: input.deploymentId,
            sequence: input.sequence,
            symbol: d.symbol,
            volume: d.volume,
            price: d.price,
            profit: d.profit ?? null,
            swap: d.swap ?? null,
            commission: d.commission ?? null,
            type: d.type,
            entry: d.entry,
            ticket: d.ticket ?? null,
            dealTicket: d.dealTicket ?? null,
            comment: d.comment ?? null,
            magic: d.magic ?? null,
            capturedAt,
          })),
        });
      }

      // Legacy unsigned snapshots remain readable for compatibility, but they are
      // deliberately excluded from trusted terminal-health and activation evidence.
    });

    await this.auditSink.append({
      action: 'UNTRUSTED_SNAPSHOT_RECEIVED',
      actorType: 'MACHINE',
      targetType: 'DEPLOYMENT',
      targetId: input.deploymentId,
      outcome: 'SUCCEEDED',
      metadataSafe: {
        sequence: input.sequence,
        positions: input.positions.length,
        orders: input.orders.length,
        deals: input.deals.length,
      },
    });
  }

  public async receiveTrustedSnapshot(input: TrustedSnapshotEnvelope) {
    try {
      return await this.persistTrustedSnapshot(input);
    } catch (error) {
      await this.auditSink.append({
        action: 'TRUSTED_TELEMETRY_REJECTED',
        actorType: 'MACHINE',
        targetType: 'DEPLOYMENT',
        targetId: input.payload.deploymentId,
        outcome: 'FAILED',
        metadataSafe: {
          terminalInstanceId: input.payload.terminalInstanceId,
          sequence: input.payload.sequence,
          reasonCode:
            error instanceof TrustedTelemetryVerificationError
              ? 'AUTHENTICITY_INVALID'
              : error instanceof ConflictException
                ? 'SEQUENCE_INVALID'
                : error instanceof ForbiddenException
                  ? 'ASSIGNMENT_INVALID'
                  : 'PAYLOAD_INVALID',
        },
      });
      throw error;
    }
  }

  private async persistTrustedSnapshot(input: TrustedSnapshotEnvelope) {
    const signingKey = process.env['TELEMETRY_SIGNING_KEY'] ?? '';
    try {
      verifyTrustedSnapshotEnvelope(input, signingKey);
    } catch (error) {
      if (error instanceof TrustedTelemetryVerificationError) {
        throw new UnauthorizedException('Trusted telemetry authentication failed');
      }
      throw error;
    }

    const payload = input.payload;
    const capturedAt = new Date(payload.capturedAt);
    const receivedAt = new Date();
    const ageMs = receivedAt.getTime() - capturedAt.getTime();
    if (ageMs > TRUSTED_TELEMETRY_MAX_AGE_MS || ageMs < -TRUSTED_TELEMETRY_MAX_FUTURE_SKEW_MS) {
      throw new BadRequestException('Trusted telemetry is outside the freshness window');
    }
    if (!payload.connected || !payload.isDemo || payload.accountMode !== 'HEDGING') {
      throw new BadRequestException(
        'Trusted telemetry must report a connected hedging demo account',
      );
    }

    const deployment = await this.prisma.deployment.findUnique({
      where: { id: payload.deploymentId },
      include: {
        account: { include: { brokerServer: { include: { broker: true } } } },
        terminalInstance: true,
      },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');
    if (deployment.terminalInstanceId !== payload.terminalInstanceId) {
      throw new ForbiddenException('Telemetry terminal assignment is invalid');
    }
    if (
      !deployment.account ||
      !deployment.account.brokerServer.isDemo ||
      deployment.account.brokerServer.name !== 'Deriv-Demo' ||
      deployment.account.brokerServer.broker.name !== 'Deriv'
    ) {
      throw new ForbiddenException(
        'Telemetry is accepted only for the assigned Deriv demo account',
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.accountSnapshot.findUnique({
        where: {
          deploymentId_sequence: {
            deploymentId: payload.deploymentId,
            sequence: payload.sequence,
          },
        },
      });
      if (existing) {
        if (
          existing.payloadDigest === input.payloadDigest &&
          existing.terminalInstanceId === payload.terminalInstanceId
        ) {
          return { accepted: true, duplicate: true };
        }
        throw new ConflictException('Telemetry sequence was already used');
      }

      const advanced = await tx.terminalInstance.updateMany({
        where: {
          id: payload.terminalInstanceId,
          deploymentId: payload.deploymentId,
          OR: [
            { lastValidTelemetrySequence: null },
            { lastValidTelemetrySequence: { lt: payload.sequence } },
          ],
        },
        data: {
          lastValidTelemetryAt: capturedAt,
          lastValidTelemetrySequence: payload.sequence,
          lastValidTelemetryDigest: input.payloadDigest,
        },
      });
      if (advanced.count !== 1) {
        throw new ConflictException('Telemetry sequence is stale or replayed');
      }

      await tx.accountSnapshot.create({
        data: {
          deploymentId: payload.deploymentId,
          terminalInstanceId: payload.terminalInstanceId,
          schemaVersion: payload.schemaVersion,
          payloadDigest: input.payloadDigest,
          accountMode: payload.accountMode,
          currency: payload.account.currency,
          connected: payload.connected,
          tradeAllowed: payload.tradeAllowed,
          automatedTrading: payload.automatedTrading,
          sequence: payload.sequence,
          balance: payload.account.balance,
          equity: payload.account.equity,
          margin: payload.account.margin,
          marginLevel: payload.account.marginLevel,
          freeMargin: payload.account.freeMargin,
          dailyLoss: payload.account.dailyLoss,
          dailyProfit: payload.account.dailyProfit,
          currentDrawdown: payload.account.currentDrawdown,
          totalOpenVolume: payload.account.totalOpenVolume,
          positionCount: payload.account.positionCount,
          pendingOrderCount: payload.account.pendingOrderCount,
          isDemo: payload.isDemo,
          capturedAt,
          receivedAt,
        },
      });

      if (payload.positions.length > 0) {
        await tx.positionSnapshot.createMany({
          data: payload.positions.map((position) => ({
            deploymentId: payload.deploymentId,
            sequence: payload.sequence,
            symbol: position.symbol,
            volume: position.volume,
            priceOpen: position.priceOpen,
            priceCurrent: position.priceCurrent,
            profit: position.profit,
            swap: position.swap,
            type: position.type,
            comment: position.comment,
            magic: position.magic,
            ticket: position.ticket,
            capturedAt,
          })),
        });
      }
      if (payload.orders.length > 0) {
        await tx.orderSnapshot.createMany({
          data: payload.orders.map((order) => ({
            deploymentId: payload.deploymentId,
            sequence: payload.sequence,
            symbol: order.symbol,
            volume: order.volume,
            priceOpen: order.priceOpen,
            stopLoss: order.stopLoss,
            takeProfit: order.takeProfit,
            type: order.type,
            comment: order.comment,
            magic: order.magic,
            ticket: order.ticket,
            expiration: order.expiration ? new Date(order.expiration) : null,
            capturedAt,
          })),
        });
      }
      if (payload.deals.length > 0) {
        await tx.dealSnapshot.createMany({
          data: payload.deals.map((deal) => ({
            deploymentId: payload.deploymentId,
            sequence: payload.sequence,
            symbol: deal.symbol,
            volume: deal.volume,
            price: deal.price,
            profit: deal.profit,
            swap: deal.swap,
            commission: deal.commission,
            type: deal.type,
            entry: deal.entry,
            ticket: deal.ticket,
            dealTicket: deal.dealTicket,
            comment: deal.comment,
            magic: deal.magic,
            capturedAt,
          })),
        });
      }
      await tx.deployment.update({
        where: { id: payload.deploymentId },
        data: { terminalStatus: 'ONLINE' as TerminalStatus },
      });
      return { accepted: true, duplicate: false };
    });

    await this.auditSink.append({
      action: 'TRUSTED_TELEMETRY_ACCEPTED',
      actorType: 'MACHINE',
      targetType: 'DEPLOYMENT',
      targetId: payload.deploymentId,
      outcome: 'SUCCEEDED',
      metadataSafe: {
        terminalInstanceId: payload.terminalInstanceId,
        sequence: payload.sequence,
        payloadDigest: input.payloadDigest,
        duplicate: result.duplicate,
      },
    });
    const runtimeManifestDigest = deployment.terminalInstance?.runtimeManifestDigest;
    const telemetryIsCurrent =
      !result.duplicate ||
      (deployment.terminalInstance?.lastValidTelemetrySequence === payload.sequence &&
        deployment.terminalInstance.lastValidTelemetryDigest === input.payloadDigest);
    const safetyLease =
      telemetryIsCurrent &&
      deployment.terminalInstance?.hostId &&
      runtimeManifestDigest &&
      RUNTIME_MANIFEST_DIGEST.test(runtimeManifestDigest)
        ? issueSafetyLease(
            {
              hostId: deployment.terminalInstance.hostId,
              terminalInstanceId: payload.terminalInstanceId,
              deploymentId: payload.deploymentId,
              runtimeManifestDigest,
              safetyEpoch: deployment.safetyEpoch,
              telemetrySequence: payload.sequence,
              telemetryDigest: input.payloadDigest,
              capturedAt: payload.capturedAt,
              automatedTrading: payload.automatedTrading,
              authorizedRuntimeState: 'STOPPED',
            },
            process.env['SAFETY_LEASE_SIGNING_KEY'] ?? '',
          )
        : null;
    const safetyReconciliationAuthorization =
      telemetryIsCurrent && runtimeManifestDigest
        ? await this.issuePendingSafetyReconciliation(
            input,
            runtimeManifestDigest,
            deployment.safetyEpoch,
          )
        : null;
    return {
      ...result,
      safetyLease,
      ...(safetyReconciliationAuthorization !== null && {
        safetyReconciliationAuthorization,
      }),
    };
  }

  private async issuePendingSafetyReconciliation(
    input: TrustedSnapshotEnvelope,
    runtimeManifestDigest: string,
    safetyEpoch: number,
  ): Promise<SafetyReconciliationEnvelope | null> {
    const payload = input.payload;
    const reconciliationSigningKey = process.env['SAFETY_RECONCILIATION_SIGNING_KEY'] ?? '';
    if (Buffer.byteLength(reconciliationSigningKey, 'utf8') < 32) return null;
    if (
      !payload.connected ||
      !payload.isDemo ||
      payload.accountMode !== 'HEDGING' ||
      payload.automatedTrading ||
      payload.account.pendingOrderCount !== 0 ||
      payload.orders.length !== 0
    ) {
      return null;
    }
    const now = new Date();
    const terminal = await this.prisma.terminalInstance.findUnique({
      where: { id: payload.terminalInstanceId },
    });
    if (
      !terminal ||
      terminal.deploymentId !== payload.deploymentId ||
      terminal.runtimeManifestDigest !== runtimeManifestDigest ||
      terminal.lastValidTelemetrySequence !== payload.sequence ||
      terminal.lastValidTelemetryDigest !== input.payloadDigest ||
      terminal.lastSafetyEvidenceStatus !== 'CONTAINED' ||
      terminal.lastSafetyEpoch !== safetyEpoch ||
      terminal.lastSafetyManifestDigest !== runtimeManifestDigest
    ) {
      return null;
    }

    let reconciliation = await this.prisma.safetyReconciliation.findFirst({
      where: {
        deploymentId: payload.deploymentId,
        terminalInstanceId: payload.terminalInstanceId,
        hostId: terminal.hostId,
        runtimeManifestDigest,
        safetyEpoch,
        status: { in: ['PENDING', 'ISSUED'] },
        requestExpiresAt: { gt: now },
      },
      orderBy: { requestedAt: 'asc' },
    });
    if (!reconciliation) return null;

    if (reconciliation.status === 'PENDING') {
      const expiresAt = new Date(
        Math.min(
          new Date(payload.capturedAt).getTime() + SAFETY_RECONCILIATION_AUTHORIZATION_LIFETIME_MS,
          now.getTime() + SAFETY_RECONCILIATION_AUTHORIZATION_LIFETIME_MS,
        ),
      );
      if (expiresAt <= now) return null;
      const nonce = randomUUID().replaceAll('-', '');
      const envelope = issueSafetyReconciliationAuthorization(
        {
          reconciliationId: reconciliation.id,
          hostId: terminal.hostId,
          terminalInstanceId: payload.terminalInstanceId,
          deploymentId: payload.deploymentId,
          runtimeManifestDigest,
          safetyEpoch,
          telemetrySequence: payload.sequence,
          telemetryDigest: input.payloadDigest,
          issuedAt: now,
          expiresAt,
          nonce,
        },
        reconciliationSigningKey,
      );
      const issued = await this.prisma.safetyReconciliation.updateMany({
        where: {
          id: reconciliation.id,
          status: 'PENDING',
          requestExpiresAt: { gt: now },
        },
        data: {
          status: 'ISSUED',
          telemetrySequence: payload.sequence,
          telemetryDigest: input.payloadDigest,
          authorizationIssuedAt: now,
          authorizationExpiresAt: expiresAt,
          authorizationNonce: nonce,
          authorizationPayloadDigest: envelope.payloadDigest,
          version: { increment: 1 },
        },
      });
      if (issued.count === 1) return envelope;
      reconciliation = await this.prisma.safetyReconciliation.findUnique({
        where: { id: reconciliation.id },
      });
      if (!reconciliation) return null;
    }

    if (
      reconciliation.status === 'ISSUED' &&
      reconciliation.authorizationExpiresAt !== null &&
      reconciliation.authorizationExpiresAt <= now
    ) {
      await this.prisma.safetyReconciliation.updateMany({
        where: {
          id: reconciliation.id,
          status: 'ISSUED',
          authorizationExpiresAt: { lte: now },
        },
        data: { status: 'EXPIRED', version: { increment: 1 } },
      });
      return null;
    }
    if (
      reconciliation.status !== 'ISSUED' ||
      reconciliation.telemetrySequence !== payload.sequence ||
      reconciliation.telemetryDigest !== input.payloadDigest ||
      reconciliation.authorizationIssuedAt === null ||
      reconciliation.authorizationExpiresAt === null ||
      reconciliation.authorizationNonce === null ||
      reconciliation.authorizationPayloadDigest === null
    ) {
      return null;
    }
    const envelope = issueSafetyReconciliationAuthorization(
      {
        reconciliationId: reconciliation.id,
        hostId: terminal.hostId,
        terminalInstanceId: payload.terminalInstanceId,
        deploymentId: payload.deploymentId,
        runtimeManifestDigest,
        safetyEpoch,
        telemetrySequence: payload.sequence,
        telemetryDigest: input.payloadDigest,
        issuedAt: reconciliation.authorizationIssuedAt,
        expiresAt: reconciliation.authorizationExpiresAt,
        nonce: reconciliation.authorizationNonce,
      },
      reconciliationSigningKey,
    );
    if (envelope.payloadDigest !== reconciliation.authorizationPayloadDigest) {
      throw new ConflictException('Safety reconciliation authorization binding changed');
    }
    return envelope;
  }

  public async receiveSafetyEvidence(input: SafetyEvidenceEnvelope) {
    try {
      return await this.persistSafetyEvidence(input);
    } catch (error) {
      await this.auditSink.append({
        action: 'INDEPENDENT_SAFETY_EVIDENCE_REJECTED',
        actorType: 'MACHINE',
        targetType: 'DEPLOYMENT',
        targetId: input.payload.deploymentId,
        outcome: 'FAILED',
        metadataSafe: {
          hostId: input.payload.hostId,
          terminalInstanceId: input.payload.terminalInstanceId,
          evidenceSequence: input.payload.evidenceSequence,
          reasonCode:
            error instanceof SafetyEvidenceVerificationError
              ? 'AUTHENTICITY_INVALID'
              : error instanceof ConflictException
                ? 'SEQUENCE_INVALID'
                : error instanceof ForbiddenException
                  ? 'ASSIGNMENT_INVALID'
                  : 'PAYLOAD_INVALID',
        },
      });
      throw error;
    }
  }

  private async persistSafetyEvidence(input: SafetyEvidenceEnvelope) {
    try {
      verifySafetyEvidenceEnvelope(input, process.env['SAFETY_EVIDENCE_SIGNING_KEY'] ?? '');
    } catch (error) {
      if (error instanceof SafetyEvidenceVerificationError) {
        throw new UnauthorizedException('Independent safety evidence authentication failed');
      }
      throw error;
    }

    const payload = input.payload;
    const observedAt = new Date(payload.observedAt);
    const validUntil = new Date(payload.validUntil);
    const receivedAt = new Date();
    const ageMs = receivedAt.getTime() - observedAt.getTime();
    if (
      ageMs > SAFETY_EVIDENCE_MAX_AGE_MS ||
      ageMs < -TRUSTED_TELEMETRY_MAX_FUTURE_SKEW_MS ||
      validUntil <= observedAt ||
      validUntil.getTime() - observedAt.getTime() > SAFETY_EVIDENCE_MAX_AGE_MS ||
      validUntil <= receivedAt
    ) {
      throw new BadRequestException('Independent safety evidence is outside the freshness window');
    }
    if (
      payload.guardStatus === 'HEALTHY' &&
      (payload.runtimeState !== 'STOPPED' ||
        !payload.automatedTradingDisabled ||
        !['LEASE_CURRENT_SAFE_STOPPED', 'RECONCILIATION_SAFE_STOPPED'].includes(payload.reasonCode))
    ) {
      throw new BadRequestException(
        'Healthy safety evidence does not prove the safe stopped state',
      );
    }

    const deployment = await this.prisma.deployment.findUnique({
      where: { id: payload.deploymentId },
      include: { terminalInstance: true },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');
    const terminal = deployment.terminalInstance;
    if (
      !terminal ||
      deployment.terminalInstanceId !== payload.terminalInstanceId ||
      terminal.id !== payload.terminalInstanceId ||
      terminal.hostId !== payload.hostId
    ) {
      throw new ForbiddenException('Safety evidence assignment is invalid');
    }
    if (
      deployment.safetyEpoch !== payload.safetyEpoch ||
      terminal.runtimeManifestDigest !== payload.runtimeManifestDigest ||
      terminal.lastValidTelemetrySequence !== payload.telemetrySequence ||
      terminal.lastValidTelemetryDigest !== payload.telemetryDigest
    ) {
      throw new ConflictException('Safety evidence binding is stale or invalid');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.safetyGuardEvidence.findUnique({
        where: {
          deploymentId_evidenceSequence: {
            deploymentId: payload.deploymentId,
            evidenceSequence: payload.evidenceSequence,
          },
        },
      });
      if (existing) {
        if (
          existing.payloadDigest === input.payloadDigest &&
          existing.terminalInstanceId === payload.terminalInstanceId
        ) {
          return { accepted: true, duplicate: true, evidenceId: existing.id };
        }
        throw new ConflictException('Safety evidence sequence was already used');
      }

      const completesReconciliation =
        payload.guardStatus === 'HEALTHY' && payload.reasonCode === 'RECONCILIATION_SAFE_STOPPED';
      const reconciliation = completesReconciliation
        ? await tx.safetyReconciliation.findFirst({
            where: {
              deploymentId: payload.deploymentId,
              terminalInstanceId: payload.terminalInstanceId,
              hostId: payload.hostId,
              runtimeManifestDigest: payload.runtimeManifestDigest,
              safetyEpoch: payload.safetyEpoch,
              telemetrySequence: payload.telemetrySequence,
              telemetryDigest: payload.telemetryDigest,
              status: 'ISSUED',
              authorizationExpiresAt: { gt: receivedAt },
            },
          })
        : null;
      if (completesReconciliation && reconciliation === null) {
        throw new ConflictException('Safety reconciliation authorization is absent or stale');
      }

      const evidence = await tx.safetyGuardEvidence.create({
        data: {
          hostId: payload.hostId,
          terminalInstanceId: payload.terminalInstanceId,
          deploymentId: payload.deploymentId,
          runtimeManifestDigest: payload.runtimeManifestDigest,
          safetyEpoch: payload.safetyEpoch,
          telemetrySequence: payload.telemetrySequence,
          telemetryDigest: payload.telemetryDigest,
          evidenceSequence: payload.evidenceSequence,
          guardStatus: payload.guardStatus,
          runtimeState: payload.runtimeState,
          automatedTradingDisabled: payload.automatedTradingDisabled,
          reasonCode: payload.reasonCode,
          observedAt,
          validUntil,
          receivedAt,
          payloadDigest: input.payloadDigest,
          signature: input.signature,
        },
      });
      const advanced = await tx.terminalInstance.updateMany({
        where: {
          id: payload.terminalInstanceId,
          deploymentId: payload.deploymentId,
          hostId: payload.hostId,
          runtimeManifestDigest: payload.runtimeManifestDigest,
          lastValidTelemetrySequence: payload.telemetrySequence,
          lastValidTelemetryDigest: payload.telemetryDigest,
          deployments: {
            some: {
              id: payload.deploymentId,
              safetyEpoch: payload.safetyEpoch,
            },
          },
          OR: [
            { lastSafetyEvidenceSequence: null },
            { lastSafetyEvidenceSequence: { lt: payload.evidenceSequence } },
          ],
        },
        data: {
          lastSafetyEvidenceAt: observedAt,
          lastSafetyEvidenceId: evidence.id,
          lastSafetyEvidenceSequence: payload.evidenceSequence,
          lastSafetyTelemetryDigest: payload.telemetryDigest,
          lastSafetyManifestDigest: payload.runtimeManifestDigest,
          lastSafetyEpoch: payload.safetyEpoch,
          lastSafetyEvidenceStatus: payload.guardStatus,
        },
      });
      if (advanced.count !== 1) {
        throw new ConflictException('Safety evidence sequence is stale or replayed');
      }
      if (reconciliation) {
        const completed = await tx.safetyReconciliation.updateMany({
          where: {
            id: reconciliation.id,
            status: 'ISSUED',
            version: reconciliation.version,
          },
          data: {
            status: 'COMPLETED',
            resultEvidenceId: evidence.id,
            completedAt: receivedAt,
            version: { increment: 1 },
          },
        });
        const resolved = await tx.riskIncident.updateMany({
          where: {
            deploymentId: payload.deploymentId,
            status: 'ACKNOWLEDGED',
          },
          data: {
            status: 'RESOLVED',
            resolvedAt: receivedAt,
            resolvedBy: reconciliation.requestedBy,
            version: { increment: 1 },
            // Releases the per-policy-and-rule key, so a later breach of the
            // same rule opens a new incident instead of joining this one.
            activeKey: null,
          },
        });
        const stopped = await tx.deployment.updateMany({
          where: {
            id: payload.deploymentId,
            terminalInstanceId: payload.terminalInstanceId,
            status: 'QUARANTINED',
            safetyEpoch: payload.safetyEpoch,
          },
          data: {
            status: 'STOPPED',
            eaStatus: 'STOPPED',
            safetyEpoch: { increment: 1 },
            version: { increment: 1 },
          },
        });
        if (completed.count !== 1 || resolved.count < 1 || stopped.count !== 1) {
          throw new ConflictException('Safety reconciliation state changed concurrently');
        }
        await tx.terminalInstance.update({
          where: { id: payload.terminalInstanceId },
          data: {
            lastPassedRiskEvaluationAt: null,
            lastPassedRiskEvaluationId: null,
            lastPassedRiskSnapshotDigest: null,
            lastPassedRiskPolicyVersion: null,
          },
        });
      }
      return {
        accepted: true,
        duplicate: false,
        evidenceId: evidence.id,
        reconciliationId: reconciliation?.id ?? null,
      };
    });

    await this.auditSink.append({
      action: 'INDEPENDENT_SAFETY_EVIDENCE_ACCEPTED',
      actorType: 'MACHINE',
      targetType: 'DEPLOYMENT',
      targetId: payload.deploymentId,
      outcome: 'SUCCEEDED',
      metadataSafe: {
        hostId: payload.hostId,
        terminalInstanceId: payload.terminalInstanceId,
        evidenceSequence: payload.evidenceSequence,
        guardStatus: payload.guardStatus,
        reasonCode: payload.reasonCode,
        duplicate: result.duplicate,
      },
    });
    if ('reconciliationId' in result && result.reconciliationId) {
      await this.auditSink.append({
        action: 'SAFETY_RECONCILIATION_COMPLETED',
        actorType: 'MACHINE',
        targetType: 'DEPLOYMENT',
        targetId: payload.deploymentId,
        outcome: 'SUCCEEDED',
        metadataSafe: {
          reconciliationId: result.reconciliationId,
          evidenceSequence: payload.evidenceSequence,
          resolvedState: 'STOPPED',
        },
      });
    }
    return { accepted: result.accepted, duplicate: result.duplicate };
  }

  public async getAccountSnapshots(deploymentId: string, limit = 20) {
    return this.prisma.accountSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestAccountSnapshot(deploymentId: string) {
    return this.prisma.accountSnapshot.findFirst({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
    });
  }

  public async getPositionSnapshots(deploymentId: string, limit = 50) {
    return this.prisma.positionSnapshot.findMany({
      where: { deploymentId },
      orderBy: { capturedAt: 'desc' },
      take: limit,
    });
  }

  public async getLatestPositions(deploymentId: string) {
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

  public async getCredentialPackage(terminalAgentUserId: string, deploymentId: string) {
    const dep = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: {
        account: {
          include: {
            credential: true,
            brokerServer: { include: { broker: { select: { name: true, status: true } } } },
          },
        },
      },
    });
    if (!dep) throw new NotFoundException('Deployment not found');
    if (!dep.terminalInstanceId || dep.terminalInstanceId !== terminalAgentUserId) {
      throw new ForbiddenException('Deployment is not assigned to this terminal instance');
    }
    if (
      !dep.account.brokerServer.isDemo ||
      dep.account.brokerServer.name !== 'Deriv-Demo' ||
      dep.account.brokerServer.broker.name !== 'Deriv' ||
      dep.account.brokerServer.broker.status !== 'ACTIVE'
    ) {
      throw new ForbiddenException(
        'Credentials are available only for the active Deriv-Demo server',
      );
    }

    const credential = dep.account.credential;
    if (!credential) throw new NotFoundException('No credentials set for this deployment');

    const opId = randomUUID();
    const { grantId, expiresAt } = await this.credentialAccessService.requestAccess(
      terminalAgentUserId,
      dep.account.id,
      opId,
    );

    const { password } = await this.credentialAccessService.consumeGrant(
      terminalAgentUserId,
      grantId,
    );

    return {
      accountNumber: dep.account.accountNumber,
      server: dep.account.brokerServer.name,
      broker: dep.account.brokerServer.broker.name,
      password,
      grantId,
      expiresAt,
    };
  }

  public async authorizeArtifactDownload(
    terminalInstanceId: string,
    deploymentId: string,
    storageKey: string,
  ): Promise<void> {
    const deployment = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: {
        artifact: {
          include: {
            versions: { select: { id: true, storageKey: true } },
            settings: { select: { storageKey: true, sha256: true } },
          },
        },
      },
    });
    if (!deployment) {
      throw new NotFoundException('Deployment not found');
    }
    if (deployment.terminalInstanceId !== terminalInstanceId) {
      throw new ForbiddenException('Deployment is not assigned to this terminal instance');
    }
    if (deployment.artifact.status !== 'READY') {
      throw new ForbiddenException('Artifact is not eligible for terminal download');
    }

    const allowedKeys = new Set<string>([deployment.artifact.storageKey]);
    for (const version of deployment.artifact.versions) {
      if (!deployment.versionId || version.id === deployment.versionId) {
        allowedKeys.add(version.storageKey);
      }
    }
    if (
      deployment.setFileName &&
      deployment.artifact.settings?.sha256 &&
      /^[0-9a-f]{64}$/u.test(deployment.artifact.settings.sha256)
    ) {
      allowedKeys.add(deployment.artifact.settings.storageKey);
    }
    if (!allowedKeys.has(storageKey)) {
      throw new ForbiddenException('Artifact is not assigned to this deployment');
    }
  }
}
