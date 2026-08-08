import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { AuditSink } from '@ruach/audit';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { EncryptionProvider } from '@ruach/encryption';
import { DI_TOKENS } from '../common/di-tokens.js';
import {
  computeAccountLoginDigest,
  DemoAttestationVerificationError,
  verifyDemoAttestationEnvelope,
} from './demo-attestation.js';
import type {
  CreateDemoVerificationInput,
  DemoAttestationEnvelope,
} from './dto/demo-verification.dto.js';

const CHALLENGE_LIFETIME_MS = 2 * 60 * 1000;
const EVIDENCE_LIFETIME_MS = 30 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 1000;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

interface AssignedTelemetryBinding {
  readonly deploymentId: string;
  readonly terminalInstanceId: string;
  readonly sequence: number;
  readonly payloadDigest: string;
}

interface ChallengeForRejection {
  readonly id: string;
  readonly accountId: string;
  readonly account: { readonly userId: string };
}

@Injectable()
export class DemoVerificationService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(DI_TOKENS.ENCRYPTION_PROVIDER) private readonly encryptionProvider: EncryptionProvider,
  ) {}

  public async createChallenge(
    userId: string,
    accountId: string,
    input: CreateDemoVerificationInput,
    idempotencyKey: string | undefined,
    correlationId?: string,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      throw new BadRequestException('Idempotency-Key must contain 8 to 128 safe characters');
    }
    const idempotencyKeyHash = createHash('sha256')
      .update(`demo-verification:${userId}:${accountId}:`, 'utf8')
      .update(idempotencyKey, 'utf8')
      .digest('hex');
    const previous = await this.prisma.demoVerificationChallenge.findUnique({
      where: { idempotencyKeyHash },
    });
    if (previous) {
      if (
        previous.accountId !== accountId ||
        previous.deploymentId !== input.deploymentId ||
        previous.requestedBy !== userId
      ) {
        throw new ConflictException('Idempotency key was already used for another request');
      }
      return this.serializeChallenge(previous, true);
    }

    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: accountId },
      include: {
        credential: true,
        brokerServer: { include: { broker: true } },
      },
    });
    if (!account) throw new NotFoundException('Trading account not found');
    if (account.userId !== userId) throw new ForbiddenException();
    if (account.status === 'REMOVED') {
      throw new ConflictException('Removed trading accounts cannot be verified');
    }
    if (
      !account.credential ||
      !account.brokerServer.isDemo ||
      account.brokerServer.name !== 'Deriv-Demo' ||
      account.brokerServer.broker.name !== 'Deriv'
    ) {
      throw new ConflictException('Only a credentialed Deriv demo account can be verified');
    }

    const deployment = await this.prisma.deployment.findUnique({
      where: { id: input.deploymentId },
      include: { terminalInstance: true },
    });
    if (!deployment) throw new NotFoundException('Deployment not found');
    if (deployment.userId !== userId || deployment.accountId !== accountId) {
      throw new ForbiddenException('Deployment does not belong to this account');
    }
    if (!['STOPPED', 'QUARANTINED'].includes(deployment.status)) {
      throw new ConflictException('Demo verification requires a stopped or quarantined deployment');
    }
    const terminal = deployment.terminalInstance;
    if (
      !terminal ||
      terminal.deploymentId !== deployment.id ||
      terminal.lastValidTelemetryAt === null ||
      terminal.lastValidTelemetrySequence === null ||
      terminal.lastValidTelemetryDigest === null
    ) {
      throw new ConflictException('Current assigned-terminal telemetry is required');
    }
    const telemetryAge = Date.now() - terminal.lastValidTelemetryAt.getTime();
    if (telemetryAge < -MAX_FUTURE_SKEW_MS || telemetryAge > EVIDENCE_LIFETIME_MS) {
      throw new ConflictException('Assigned-terminal telemetry is stale');
    }
    const verifierHostId = this.configuredUuid(
      'INDEPENDENT_DEMO_VERIFIER_HOST_ID',
      process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'],
    );
    if (terminal.hostId === verifierHostId) {
      throw new ConflictException(
        'Independent verifier must run on a different host from the assigned terminal',
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + CHALLENGE_LIFETIME_MS);
    const challenge = await this.prisma.$transaction(async (tx) => {
      await tx.demoVerificationChallenge.updateMany({
        where: {
          accountId,
          status: 'PENDING',
          expiresAt: { lte: now },
        },
        data: { status: 'EXPIRED', rejectedReasonCode: 'CHALLENGE_EXPIRED' },
      });
      const active = await tx.demoVerificationChallenge.findFirst({
        where: { accountId, status: 'PENDING', expiresAt: { gt: now } },
      });
      if (active) {
        throw new ConflictException('A demo verification request is already active');
      }
      const created = await tx.demoVerificationChallenge.create({
        data: {
          accountId,
          deploymentId: deployment.id,
          terminalInstanceId: terminal.id,
          assignedHostId: terminal.hostId,
          requestedBy: userId,
          idempotencyKeyHash,
          challengeNonce: randomBytes(32).toString('base64url'),
          expiresAt,
        },
      });
      await tx.tradingAccount.update({
        where: { id: accountId },
        data: {
          status: 'PENDING',
          verificationStatus: 'VERIFYING',
          rejectedReasonCode: null,
          version: { increment: 1 },
        },
      });
      return created;
    });

    await this.auditSink.append({
      action: 'DEMO_VERIFICATION_REQUESTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'TRADING_ACCOUNT',
      targetId: accountId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: {
        challengeId: challenge.id,
        deploymentId: deployment.id,
        terminalInstanceId: terminal.id,
        expiresAt: challenge.expiresAt.toISOString(),
      },
    });
    return this.serializeChallenge(challenge, false);
  }

  public async bindAssignedTelemetry(input: AssignedTelemetryBinding) {
    const now = new Date();
    const challenge = await this.prisma.demoVerificationChallenge.findFirst({
      where: {
        deploymentId: input.deploymentId,
        terminalInstanceId: input.terminalInstanceId,
        status: 'PENDING',
      },
      include: { attestations: true },
      orderBy: { requestedAt: 'desc' },
    });
    if (!challenge) return null;
    if (challenge.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.demoVerificationChallenge.updateMany({
        where: { id: challenge.id, status: 'PENDING' },
        data: { status: 'EXPIRED', rejectedReasonCode: 'CHALLENGE_EXPIRED' },
      });
      return null;
    }
    if (challenge.attestations.length > 0 || challenge.claimedAt !== null) {
      if (
        challenge.telemetrySequence !== input.sequence ||
        challenge.telemetryDigest !== input.payloadDigest
      ) {
        return null;
      }
    } else {
      await this.prisma.demoVerificationChallenge.update({
        where: { id: challenge.id },
        data: {
          telemetrySequence: input.sequence,
          telemetryDigest: input.payloadDigest,
          version: { increment: 1 },
        },
      });
    }
    return {
      schemaVersion: 'RT-DEMO-ATTESTATION-CHALLENGE-1',
      challengeId: challenge.id,
      challengeNonce: challenge.challengeNonce,
      sourceType: 'ASSIGNED_TERMINAL',
      sourceId: challenge.terminalInstanceId,
      sourceHostId: challenge.assignedHostId,
      accountId: challenge.accountId,
      deploymentId: challenge.deploymentId,
      terminalInstanceId: challenge.terminalInstanceId,
      telemetrySequence: input.sequence,
      telemetryDigest: input.payloadDigest,
      expiresAt: challenge.expiresAt.toISOString(),
      capabilityProfile: 'DERIV_MT5_HEDGING_DEMO_V1',
    };
  }

  public async claimIndependentChallenge() {
    const verifierId = this.configuredUuid(
      'INDEPENDENT_DEMO_VERIFIER_ID',
      process.env['INDEPENDENT_DEMO_VERIFIER_ID'],
    );
    const verifierHostId = this.configuredUuid(
      'INDEPENDENT_DEMO_VERIFIER_HOST_ID',
      process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'],
    );
    const now = new Date();
    const challenge = await this.prisma.demoVerificationChallenge.findFirst({
      where: {
        status: 'PENDING',
        expiresAt: { gt: now },
        telemetrySequence: { not: null },
        telemetryDigest: { not: null },
        claimedAt: null,
      },
      include: {
        account: {
          include: {
            credential: true,
            brokerServer: { include: { broker: true } },
          },
        },
      },
      orderBy: { requestedAt: 'asc' },
    });
    if (!challenge) return { challenge: null };
    if (challenge.assignedHostId === verifierHostId) {
      await this.rejectChallenge(challenge, 'VERIFIER_HOST_NOT_INDEPENDENT');
      throw new ConflictException('Independent verifier host conflicts with assigned host');
    }
    if (!challenge.account.credential) {
      await this.rejectChallenge(challenge, 'CREDENTIAL_MISSING');
      throw new ConflictException('Trading credential is missing');
    }

    const claimed = await this.prisma.demoVerificationChallenge.updateMany({
      where: {
        id: challenge.id,
        status: 'PENDING',
        expiresAt: { gt: now },
        claimedAt: null,
      },
      data: {
        independentVerifierId: verifierId,
        independentVerifierHostId: verifierHostId,
        claimedAt: now,
        credentialDisclosedAt: now,
        version: { increment: 1 },
      },
    });
    if (claimed.count !== 1) return { challenge: null };

    const credential = challenge.account.credential;
    let password: string;
    try {
      password = await this.encryptionProvider.decrypt(
        {
          algorithm: credential.algorithm,
          ciphertext: credential.encryptedPassword,
          keyVersion: credential.keyVersion,
          wrappedDataKey: Buffer.from(credential.wrappedDataKey).toString('base64'),
        },
        { purpose: 'trading', tenantId: challenge.account.userId },
      );
    } catch {
      await this.rejectChallenge(challenge, 'CREDENTIAL_DECRYPTION_FAILED');
      throw new ConflictException('Verifier credential package could not be prepared');
    }

    await this.auditSink.append({
      action: 'INDEPENDENT_VERIFIER_CREDENTIAL_DISCLOSED',
      actorType: 'MACHINE',
      actorMachineId: verifierId,
      targetType: 'DEMO_VERIFICATION_CHALLENGE',
      targetId: challenge.id,
      targetOwnerUserId: challenge.account.userId,
      outcome: 'SUCCEEDED',
      metadataSafe: {
        accountId: challenge.accountId,
        deploymentId: challenge.deploymentId,
        verifierHostId,
        credentialVersion: credential.version,
      },
    });

    return {
      challenge: {
        schemaVersion: 'RT-DEMO-ATTESTATION-CHALLENGE-1',
        challengeId: challenge.id,
        challengeNonce: challenge.challengeNonce,
        sourceType: 'INDEPENDENT_VERIFIER',
        sourceId: verifierId,
        sourceHostId: verifierHostId,
        accountId: challenge.accountId,
        deploymentId: challenge.deploymentId,
        terminalInstanceId: challenge.terminalInstanceId,
        telemetrySequence: challenge.telemetrySequence,
        telemetryDigest: challenge.telemetryDigest,
        serverName: challenge.account.brokerServer.name,
        brokerName: challenge.account.brokerServer.broker.name,
        accountNumber: challenge.account.accountNumber,
        password,
        expiresAt: challenge.expiresAt.toISOString(),
        capabilityProfile: 'DERIV_MT5_HEDGING_DEMO_V1',
      },
    };
  }

  public async receiveAttestation(
    input: DemoAttestationEnvelope,
    expectedSourceType?: 'ASSIGNED_TERMINAL' | 'INDEPENDENT_VERIFIER',
  ) {
    if (expectedSourceType !== undefined && input.payload.sourceType !== expectedSourceType) {
      await this.auditSink.append({
        action: 'DEMO_ATTESTATION_REJECTED',
        actorType: 'MACHINE',
        actorMachineId: input.payload.sourceId,
        targetType: 'DEMO_VERIFICATION_CHALLENGE',
        targetId: input.payload.challengeId,
        outcome: 'FAILED',
        reasonCode: 'SOURCE_DOMAIN_INVALID',
        metadataSafe: {
          expectedSourceType,
          receivedSourceType: input.payload.sourceType,
        },
      });
      throw new UnauthorizedException('Demo attestation source domain is invalid');
    }
    try {
      verifyDemoAttestationEnvelope(
        input,
        process.env['DEMO_ASSIGNED_ATTESTATION_SIGNING_KEY'] ?? '',
        process.env['INDEPENDENT_DEMO_ATTESTATION_SIGNING_KEY'] ?? '',
      );
    } catch (error) {
      await this.auditSink.append({
        action: 'DEMO_ATTESTATION_REJECTED',
        actorType: 'MACHINE',
        actorMachineId: input.payload.sourceId,
        targetType: 'DEMO_VERIFICATION_CHALLENGE',
        targetId: input.payload.challengeId,
        outcome: 'FAILED',
        reasonCode: 'AUTHENTICITY_INVALID',
        metadataSafe: { sourceType: input.payload.sourceType },
      });
      if (error instanceof DemoAttestationVerificationError) {
        throw new UnauthorizedException('Demo attestation authentication failed');
      }
      throw error;
    }

    const challenge = await this.prisma.demoVerificationChallenge.findUnique({
      where: { id: input.payload.challengeId },
      include: {
        account: { include: { brokerServer: { include: { broker: true } } } },
        attestations: true,
      },
    });
    if (!challenge) throw new NotFoundException('Demo verification challenge not found');
    if (challenge.status === 'VERIFIED') {
      const prior = challenge.attestations.find(
        (attestation) => attestation.sourceType === input.payload.sourceType,
      );
      if (prior?.payloadDigest === input.payloadDigest) {
        return { accepted: true, duplicate: true, verified: true };
      }
      throw new ConflictException('Demo verification challenge is already complete');
    }
    if (challenge.status !== 'PENDING') {
      throw new ConflictException('Demo verification challenge is not active');
    }

    const reason = this.semanticRejectionReason(challenge, input);
    if (reason !== null) {
      await this.rejectChallenge(challenge, reason);
      throw new BadRequestException(`Demo attestation rejected: ${reason}`);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await tx.demoVerificationChallenge.findUnique({
        where: { id: challenge.id },
        include: { attestations: true },
      });
      if (!current || current.status !== 'PENDING') {
        throw new ConflictException('Demo verification challenge is no longer active');
      }
      const existing = current.attestations.find(
        (attestation) => attestation.sourceType === input.payload.sourceType,
      );
      if (existing) {
        if (existing.payloadDigest === input.payloadDigest) {
          return { accepted: true, duplicate: true, verified: false };
        }
        throw new ConflictException('Attestation source already supplied different evidence');
      }

      const payload = input.payload;
      await tx.demoAttestation.create({
        data: {
          challengeId: challenge.id,
          sourceType: payload.sourceType,
          sourceId: payload.sourceId,
          sourceHostId: payload.sourceHostId,
          serverName: payload.serverName,
          brokerName: payload.brokerName,
          accountLoginDigest: payload.accountLoginDigest,
          environmentType: payload.environmentType,
          tradeMode: payload.tradeMode,
          accountMode: payload.accountMode,
          currency: payload.currency,
          capabilityProfile: payload.capabilityProfile,
          connected: payload.connected,
          telemetrySequence: payload.telemetrySequence,
          telemetryDigest: payload.telemetryDigest,
          observedAt: new Date(payload.observedAt),
          validUntil: new Date(payload.validUntil),
          payloadDigest: input.payloadDigest,
          signature: input.signature,
        },
      });

      const other = current.attestations[0];
      if (!other) {
        await tx.tradingAccount.update({
          where: { id: challenge.accountId },
          data: {
            status: 'PENDING',
            verificationStatus: 'VERIFYING',
            lastAttestedAt: new Date(payload.observedAt),
            version: { increment: 1 },
          },
        });
        return { accepted: true, duplicate: false, verified: false };
      }
      const matching =
        other.sourceType !== payload.sourceType &&
        other.sourceHostId !== payload.sourceHostId &&
        other.serverName === payload.serverName &&
        other.brokerName === payload.brokerName &&
        other.accountLoginDigest === payload.accountLoginDigest &&
        other.environmentType === payload.environmentType &&
        other.tradeMode === payload.tradeMode &&
        other.accountMode === payload.accountMode &&
        other.currency === payload.currency &&
        other.capabilityProfile === payload.capabilityProfile &&
        other.connected === payload.connected &&
        other.telemetrySequence === payload.telemetrySequence &&
        other.telemetryDigest === payload.telemetryDigest;
      if (!matching) {
        await tx.demoVerificationChallenge.update({
          where: { id: challenge.id },
          data: {
            status: 'REJECTED',
            rejectedReasonCode: 'ATTESTATIONS_MISMATCH',
            completedAt: new Date(),
            version: { increment: 1 },
          },
        });
        await tx.tradingAccount.update({
          where: { id: challenge.accountId },
          data: {
            status: 'ERROR',
            verificationStatus: 'REJECTED',
            rejectedReasonCode: 'ATTESTATIONS_MISMATCH',
            version: { increment: 1 },
          },
        });
        return {
          accepted: false,
          duplicate: false,
          verified: false,
          reasonCode: 'ATTESTATIONS_MISMATCH',
        };
      }

      const assignedDigest =
        payload.sourceType === 'ASSIGNED_TERMINAL' ? input.payloadDigest : other.payloadDigest;
      const independentDigest =
        payload.sourceType === 'INDEPENDENT_VERIFIER' ? input.payloadDigest : other.payloadDigest;
      const verifiedAt = new Date();
      await tx.demoVerificationChallenge.update({
        where: { id: challenge.id },
        data: {
          status: 'VERIFIED',
          completedAt: verifiedAt,
          rejectedReasonCode: null,
          version: { increment: 1 },
        },
      });
      await tx.tradingAccount.update({
        where: { id: challenge.accountId },
        data: {
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED_DEMO',
          verifiedTradeMode: payload.tradeMode,
          verifiedAccountMode: payload.accountMode,
          verifiedCurrency: payload.currency,
          assignedTerminalAttestationDigest: assignedDigest,
          independentAttestationDigest: independentDigest,
          verifiedAt,
          lastAttestedAt: new Date(payload.observedAt),
          rejectedReasonCode: null,
          version: { increment: 1 },
        },
      });
      return { accepted: true, duplicate: false, verified: true };
    });

    await this.auditSink.append({
      action: result.verified ? 'DEMO_VERIFICATION_SUCCEEDED' : 'DEMO_ATTESTATION_ACCEPTED',
      actorType: 'MACHINE',
      actorMachineId: input.payload.sourceId,
      targetType: 'TRADING_ACCOUNT',
      targetId: challenge.accountId,
      targetOwnerUserId: challenge.account.userId,
      outcome: result.accepted ? 'SUCCEEDED' : 'FAILED',
      ...(!result.accepted && { reasonCode: result.reasonCode }),
      metadataSafe: {
        challengeId: challenge.id,
        sourceType: input.payload.sourceType,
        sourceHostId: input.payload.sourceHostId,
        payloadDigest: input.payloadDigest,
        verified: result.verified,
      },
    });
    if (!result.accepted) {
      throw new BadRequestException(`Demo attestation rejected: ${result.reasonCode}`);
    }
    return result;
  }

  private semanticRejectionReason(
    challenge: Awaited<ReturnType<PrismaClient['demoVerificationChallenge']['findUnique']>> & {
      account: {
        userId: string;
        accountNumber: string;
        brokerServer: { name: string; isDemo: boolean; broker: { name: string } };
      };
    },
    input: DemoAttestationEnvelope,
  ): string | null {
    const payload = input.payload;
    const observedAt = new Date(payload.observedAt);
    const validUntil = new Date(payload.validUntil);
    const now = Date.now();
    if (
      observedAt.getTime() > now + MAX_FUTURE_SKEW_MS ||
      now - observedAt.getTime() > EVIDENCE_LIFETIME_MS ||
      validUntil.getTime() <= now ||
      validUntil.getTime() - observedAt.getTime() > EVIDENCE_LIFETIME_MS
    ) {
      return 'EVIDENCE_STALE';
    }
    if (
      challenge.expiresAt.getTime() <= now ||
      payload.challengeNonce !== challenge.challengeNonce
    ) {
      return 'CHALLENGE_INVALID';
    }
    if (
      payload.accountId !== challenge.accountId ||
      payload.deploymentId !== challenge.deploymentId ||
      payload.terminalInstanceId !== challenge.terminalInstanceId
    ) {
      return 'CHALLENGE_BINDING_MISMATCH';
    }
    if (
      challenge.telemetrySequence === null ||
      challenge.telemetryDigest === null ||
      payload.telemetrySequence !== challenge.telemetrySequence ||
      payload.telemetryDigest !== challenge.telemetryDigest
    ) {
      return 'TELEMETRY_BINDING_MISMATCH';
    }
    if (
      payload.sourceType === 'ASSIGNED_TERMINAL' &&
      (payload.sourceId !== challenge.terminalInstanceId ||
        payload.sourceHostId !== challenge.assignedHostId)
    ) {
      return 'ASSIGNED_SOURCE_MISMATCH';
    }
    const verifierId = process.env['INDEPENDENT_DEMO_VERIFIER_ID'];
    const verifierHostId = process.env['INDEPENDENT_DEMO_VERIFIER_HOST_ID'];
    if (
      payload.sourceType === 'INDEPENDENT_VERIFIER' &&
      (payload.sourceId !== verifierId ||
        payload.sourceHostId !== verifierHostId ||
        challenge.independentVerifierId !== verifierId ||
        challenge.independentVerifierHostId !== verifierHostId ||
        challenge.claimedAt === null ||
        payload.sourceHostId === challenge.assignedHostId)
    ) {
      return 'INDEPENDENT_SOURCE_MISMATCH';
    }
    if (
      !payload.connected ||
      payload.environmentType !== 'DEMO' ||
      payload.tradeMode !== 'DEMO' ||
      payload.accountMode !== 'HEDGING' ||
      payload.capabilityProfile !== 'DERIV_MT5_HEDGING_DEMO_V1'
    ) {
      return 'NOT_DERIV_HEDGING_DEMO';
    }
    if (
      !challenge.account.brokerServer.isDemo ||
      payload.serverName !== challenge.account.brokerServer.name ||
      payload.brokerName !== challenge.account.brokerServer.broker.name
    ) {
      return 'BROKER_SERVER_MISMATCH';
    }
    const expectedLoginDigest = computeAccountLoginDigest(
      challenge.account.accountNumber,
      process.env['ACCOUNT_ATTESTATION_LOOKUP_KEY'] ?? '',
    );
    if (payload.accountLoginDigest !== expectedLoginDigest) {
      return 'ACCOUNT_LOGIN_MISMATCH';
    }
    return null;
  }

  private async rejectChallenge(challenge: ChallengeForRejection, reasonCode: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.demoVerificationChallenge.updateMany({
        where: { id: challenge.id, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          rejectedReasonCode: reasonCode,
          completedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.tradingAccount.updateMany({
        where: { id: challenge.accountId, status: { not: 'REMOVED' } },
        data: {
          status: 'ERROR',
          verificationStatus: 'REJECTED',
          rejectedReasonCode: reasonCode,
          version: { increment: 1 },
        },
      });
    });
    await this.auditSink.append({
      action: 'DEMO_VERIFICATION_REJECTED',
      actorType: 'SYSTEM',
      targetType: 'TRADING_ACCOUNT',
      targetId: challenge.accountId,
      targetOwnerUserId: challenge.account.userId,
      outcome: 'FAILED',
      reasonCode,
      metadataSafe: { challengeId: challenge.id },
    });
  }

  private configuredUuid(name: string, value: string | undefined): string {
    if (!value || !UUID.test(value)) {
      throw new ConflictException(`${name} is not configured`);
    }
    return value;
  }

  private serializeChallenge(
    challenge: {
      id: string;
      accountId: string;
      deploymentId: string;
      terminalInstanceId: string;
      status: string;
      requestedAt: Date;
      expiresAt: Date;
      completedAt: Date | null;
      rejectedReasonCode: string | null;
    },
    duplicate: boolean,
  ) {
    return {
      id: challenge.id,
      accountId: challenge.accountId,
      deploymentId: challenge.deploymentId,
      terminalInstanceId: challenge.terminalInstanceId,
      status: challenge.status,
      requestedAt: challenge.requestedAt,
      expiresAt: challenge.expiresAt,
      completedAt: challenge.completedAt,
      rejectedReasonCode: challenge.rejectedReasonCode,
      duplicate,
    };
  }
}
