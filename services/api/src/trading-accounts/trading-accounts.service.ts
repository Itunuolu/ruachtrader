import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import type { PrismaClient, TradingAccountStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import type { EncryptionProvider } from '@ruach/encryption';
import { DI_TOKENS } from '../common/di-tokens.js';
import type { CreateAccountInput } from './dto/create-account.dto.js';
import type { ReplaceCredentialsInput } from './dto/replace-credentials.dto.js';

@Injectable()
export class TradingAccountsService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(DI_TOKENS.ENCRYPTION_PROVIDER) private readonly encryptionProvider: EncryptionProvider,
  ) {}

  public async createAccount(userId: string, input: CreateAccountInput, correlationId?: string) {
    const server = await this.prisma.brokerServer.findUnique({
      where: { id: input.brokerServerId },
      include: { broker: true },
    });
    if (!server) {
      throw new NotFoundException('Broker server not found');
    }
    if (
      !server.isDemo ||
      server.name !== 'Deriv-Demo' ||
      server.broker.name !== 'Deriv' ||
      server.broker.status !== 'ACTIVE'
    ) {
      throw new ForbiddenException('Only the Deriv-Demo MT5 server is supported');
    }

    const existing = await this.prisma.tradingAccount.findUnique({
      where: { userId_accountNumber: { userId, accountNumber: input.accountNumber } },
    });
    if (existing) {
      throw new ConflictException('Account number already registered');
    }

    const envelope = await this.encryptionProvider.encrypt(input.password, {
      purpose: 'trading',
      tenantId: userId,
    });

    const account = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tradingAccount.create({
        data: {
          userId,
          brokerServerId: input.brokerServerId,
          accountNumber: input.accountNumber,
          accountLabel: input.accountLabel ?? null,
          status: 'PENDING' as TradingAccountStatus,
        },
      });

      await tx.tradingAccountCredential.create({
        data: {
          tradingAccountId: created.id,
          encryptedPassword: envelope.ciphertext,
          keyVersion: envelope.keyVersion,
          algorithm: envelope.algorithm,
          wrappedDataKey: Buffer.from(envelope.wrappedDataKey, 'base64'),
        },
      });

      await this.auditSink.append(
        {
          action: 'TRADING_ACCOUNT_CREATED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'TRADING_ACCOUNT',
          targetId: created.id,
          targetOwnerUserId: userId,
          outcome: 'SUCCEEDED',
          ...(correlationId !== undefined && { correlationId }),
          metadataSafe: {
            brokerServerId: input.brokerServerId,
            accountNumber: input.accountNumber,
            keyVersion: envelope.keyVersion,
          },
        },
        tx,
      );

      return created;
    });

    return {
      id: account.id,
      accountNumber: account.accountNumber,
      accountLabel: account.accountLabel,
      status: account.status,
      verificationStatus: account.verificationStatus,
      isDemo: true,
      brokerServer: {
        id: server.id,
        name: server.name,
        brokerName: server.broker.name,
        broker: { name: server.broker.name },
      },
      createdAt: account.createdAt,
    };
  }

  public async listAccounts(userId: string) {
    return this.prisma.tradingAccount.findMany({
      where: { userId, status: { not: 'REMOVED' as TradingAccountStatus } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        accountNumber: true,
        accountLabel: true,
        status: true,
        verificationStatus: true,
        verifiedAt: true,
        rejectedReasonCode: true,
        brokerServer: { select: { id: true, name: true, broker: { select: { name: true } } } },
        createdAt: true,
      },
    });
  }

  public async getAccount(userId: string, accountId: string) {
    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: accountId },
      include: {
        brokerServer: { include: { broker: { select: { name: true } } } },
      },
    });

    if (!account) {
      throw new NotFoundException('Trading account not found');
    }
    if (account.userId !== userId) {
      throw new ForbiddenException();
    }

    return {
      id: account.id,
      accountNumber: account.accountNumber,
      accountLabel: account.accountLabel,
      status: account.status,
      verificationStatus: account.verificationStatus,
      verifiedTradeMode: account.verifiedTradeMode,
      verifiedAccountMode: account.verifiedAccountMode,
      verifiedCurrency: account.verifiedCurrency,
      verifiedAt: account.verifiedAt,
      rejectedReasonCode: account.rejectedReasonCode,
      brokerServer: {
        id: account.brokerServer.id,
        name: account.brokerServer.name,
        brokerName: account.brokerServer.broker.name,
      },
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    };
  }

  public async replaceCredentials(
    userId: string,
    accountId: string,
    input: ReplaceCredentialsInput,
    correlationId?: string,
  ) {
    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: accountId },
      include: { credential: true },
    });

    if (!account) {
      throw new NotFoundException('Trading account not found');
    }
    if (account.userId !== userId) {
      throw new ForbiddenException();
    }

    const envelope = await this.encryptionProvider.encrypt(input.password, {
      purpose: 'trading',
      tenantId: userId,
    });

    await this.prisma.$transaction(async (tx) => {
      if (account.credential) {
        await tx.tradingAccountCredential.update({
          where: { id: account.credential.id },
          data: {
            encryptedPassword: envelope.ciphertext,
            keyVersion: envelope.keyVersion,
            algorithm: envelope.algorithm,
            wrappedDataKey: Buffer.from(envelope.wrappedDataKey, 'base64'),
            version: { increment: 1 },
          },
        });
      } else {
        await tx.tradingAccountCredential.create({
          data: {
            tradingAccountId: account.id,
            encryptedPassword: envelope.ciphertext,
            keyVersion: envelope.keyVersion,
            algorithm: envelope.algorithm,
            wrappedDataKey: Buffer.from(envelope.wrappedDataKey, 'base64'),
          },
        });
      }
      await tx.demoVerificationChallenge.updateMany({
        where: { accountId, status: 'PENDING' },
        data: {
          status: 'EXPIRED',
          rejectedReasonCode: 'CREDENTIAL_REPLACED',
          completedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.tradingAccount.update({
        where: { id: accountId },
        data: {
          status: 'PENDING' as TradingAccountStatus,
          verificationStatus: 'STALE',
          verifiedTradeMode: null,
          verifiedAccountMode: null,
          verifiedCurrency: null,
          assignedTerminalAttestationDigest: null,
          independentAttestationDigest: null,
          verifiedAt: null,
          lastAttestedAt: null,
          rejectedReasonCode: 'CREDENTIAL_REPLACED',
          version: { increment: 1 },
        },
      });

      await this.auditSink.append(
        {
          action: 'TRADING_ACCOUNT_CREDENTIAL_REPLACED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'TRADING_ACCOUNT',
          targetId: account.id,
          targetOwnerUserId: userId,
          outcome: 'SUCCEEDED',
          ...(correlationId !== undefined && { correlationId }),
          metadataSafe: { keyVersion: envelope.keyVersion },
        },
        tx,
      );
    });
  }

  public async removeAccount(userId: string, accountId: string, correlationId?: string) {
    const account = await this.prisma.tradingAccount.findUnique({
      where: { id: accountId },
    });

    if (!account) {
      throw new NotFoundException('Trading account not found');
    }
    if (account.userId !== userId) {
      throw new ForbiddenException();
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.demoVerificationChallenge.updateMany({
        where: { accountId, status: 'PENDING' },
        data: {
          status: 'EXPIRED',
          rejectedReasonCode: 'ACCOUNT_REMOVED',
          completedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.tradingAccount.update({
        where: { id: accountId },
        data: {
          status: 'REMOVED' as TradingAccountStatus,
          verificationStatus: 'STALE',
          version: { increment: 1 },
        },
      });

      await this.auditSink.append(
        {
          action: 'TRADING_ACCOUNT_REMOVED',
          actorType: 'USER',
          actorUserId: userId,
          targetType: 'TRADING_ACCOUNT',
          targetId: account.id,
          targetOwnerUserId: userId,
          outcome: 'SUCCEEDED',
          ...(correlationId !== undefined && { correlationId }),
        },
        tx,
      );
    });
  }
}
