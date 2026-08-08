import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';
import type { EncryptionProvider } from '@ruach/encryption';
import { DI_TOKENS } from '../common/di-tokens.js';

@Injectable()
export class CredentialAccessService {
  private readonly GRANT_DURATION_MS = 5 * 60 * 1000;

  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(DI_TOKENS.ENCRYPTION_PROVIDER) private readonly encryptionProvider: EncryptionProvider,
  ) {}

  public async requestAccess(
    terminalAgentUserId: string,
    tradingAccountId: string,
    operationId: string,
    correlationId?: string,
  ) {
    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: tradingAccountId },
      include: {
        credential: true,
        deployments: {
          where: {
            terminalInstanceId: terminalAgentUserId,
            status: { not: 'TERMINATED' },
          },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (!account || account.deployments.length !== 1) {
      throw new NotFoundException('Trading account not found');
    }

    if (!account.credential) {
      throw new NotFoundException('No credentials set for this account');
    }
    const credential = account.credential;

    const grant = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tradingAccountCredentialAccessGrant.create({
        data: {
          credentialId: credential.id,
          terminalAgentId: terminalAgentUserId,
          operationId,
          expiresAt: new Date(Date.now() + this.GRANT_DURATION_MS),
        },
      });
      await this.auditSink.append(
        {
          action: 'CREDENTIAL_ACCESS_GRANTED',
          actorType: 'MACHINE',
          actorUserId: terminalAgentUserId,
          targetType: 'TRADING_ACCOUNT_CREDENTIAL',
          targetId: credential.id,
          targetOwnerUserId: account.userId,
          outcome: 'SUCCEEDED',
          ...(correlationId !== undefined && { correlationId }),
          metadataSafe: {
            grantId: created.id,
            operationId,
            expiresAt: created.expiresAt.toISOString(),
            keyVersion: credential.keyVersion,
          },
        },
        tx,
      );
      return created;
    });

    return { grantId: grant.id, expiresAt: grant.expiresAt };
  }

  public async consumeGrant(terminalAgentUserId: string, grantId: string, correlationId?: string) {
    const grant = await this.prisma.tradingAccountCredentialAccessGrant.findUnique({
      where: { id: grantId },
      include: {
        credential: {
          include: { tradingAccount: { select: { userId: true } } },
        },
      },
    });

    if (!grant) {
      throw new NotFoundException('Access grant not found');
    }

    if (grant.terminalAgentId !== terminalAgentUserId) {
      throw new ForbiddenException('This grant belongs to a different terminal agent');
    }

    if (grant.consumedAt) {
      throw new UnauthorizedException('Grant already consumed');
    }

    if (grant.revokedAt) {
      throw new UnauthorizedException('Grant has been revoked');
    }

    if (grant.expiresAt < new Date()) {
      throw new UnauthorizedException('Grant has expired');
    }

    const envelope = {
      algorithm: grant.credential.algorithm,
      ciphertext: grant.credential.encryptedPassword,
      keyVersion: grant.credential.keyVersion,
      wrappedDataKey: Buffer.from(grant.credential.wrappedDataKey).toString('base64'),
    };

    const consumedAt = new Date();
    const claimed = await this.prisma.$transaction(async (tx) => {
      const result = await tx.tradingAccountCredentialAccessGrant.updateMany({
        where: {
          id: grantId,
          terminalAgentId: terminalAgentUserId,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: consumedAt },
        },
        data: { consumedAt },
      });
      if (result.count === 1) {
        await this.auditSink.append(
          {
            action: 'CREDENTIAL_ACCESS_CLAIMED',
            actorType: 'MACHINE',
            actorUserId: terminalAgentUserId,
            targetType: 'TRADING_ACCOUNT_CREDENTIAL',
            targetId: grant.credential.id,
            targetOwnerUserId: grant.credential.tradingAccount.userId,
            outcome: 'ACCEPTED',
            ...(correlationId !== undefined && { correlationId }),
            metadataSafe: { grantId, operationId: grant.operationId },
          },
          tx,
        );
      }
      return result;
    });
    if (claimed.count !== 1) {
      throw new UnauthorizedException('Grant is no longer available');
    }

    let plaintextPassword: string;
    try {
      plaintextPassword = await this.encryptionProvider.decrypt(envelope, {
        purpose: 'trading',
        tenantId: grant.credential.tradingAccount.userId,
      });
    } catch {
      await this.auditSink.append({
        action: 'CREDENTIAL_DECRYPT_FAILED',
        actorType: 'MACHINE',
        actorUserId: terminalAgentUserId,
        targetType: 'TRADING_ACCOUNT_CREDENTIAL',
        targetId: grant.credential.id,
        targetOwnerUserId: grant.credential.tradingAccount.userId,
        outcome: 'FAILED',
        reasonCode: 'DECRYPTION_FAILED',
        ...(correlationId !== undefined && { correlationId }),
        metadataSafe: {
          grantId,
          operationId: grant.operationId,
          keyVersion: grant.credential.keyVersion,
        },
      });
      throw new UnauthorizedException('Credential could not be released');
    }

    await this.auditSink.append({
      action: 'CREDENTIAL_ACCESS_CONSUMED',
      actorType: 'MACHINE',
      actorUserId: terminalAgentUserId,
      targetType: 'TRADING_ACCOUNT_CREDENTIAL',
      targetId: grant.credential.id,
      targetOwnerUserId: grant.credential.tradingAccount.userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { grantId, operationId: grant.operationId },
    });

    return { password: plaintextPassword };
  }

  public async revokeGrant(terminalAgentUserId: string, grantId: string, correlationId?: string) {
    const grant = await this.prisma.tradingAccountCredentialAccessGrant.findUnique({
      where: { id: grantId },
    });

    if (!grant) {
      throw new NotFoundException('Access grant not found');
    }

    if (grant.terminalAgentId !== terminalAgentUserId) {
      throw new ForbiddenException('This grant belongs to a different terminal agent');
    }

    if (grant.consumedAt) {
      throw new UnauthorizedException('Cannot revoke a consumed grant');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tradingAccountCredentialAccessGrant.update({
        where: { id: grantId },
        data: { revokedAt: new Date() },
      });
      await this.auditSink.append(
        {
          action: 'CREDENTIAL_ACCESS_REVOKED',
          actorType: 'MACHINE',
          actorUserId: terminalAgentUserId,
          targetType: 'TRADING_ACCOUNT_CREDENTIAL',
          targetId: grant.credentialId,
          outcome: 'SUCCEEDED',
          ...(correlationId !== undefined && { correlationId }),
          metadataSafe: { grantId },
        },
        tx,
      );
    });
  }
}
