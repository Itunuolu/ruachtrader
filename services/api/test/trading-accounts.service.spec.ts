import { TradingAccountsService } from '../src/trading-accounts/trading-accounts.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { EncryptionProvider } from '@ruach/encryption' with { 'resolution-mode': 'import' };
import { refusal } from './helpers/refusal';

function createMockPrisma(): PrismaClient {
  const prisma = {
    brokerServer: {
      findUnique: jest.fn(),
    },
    tradingAccount: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    tradingAccountCredential: {
      create: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    demoVerificationChallenge: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: jest.fn() as jest.Mock,
  };
  prisma.$transaction.mockImplementation(
    async (callback: (transaction: typeof prisma) => unknown) => callback(prisma),
  );
  return prisma as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return { append: jest.fn().mockResolvedValue('audit-id') };
}

function createMockEncryption(): EncryptionProvider {
  return {
    encrypt: jest.fn().mockResolvedValue({
      algorithm: 'aes-256-gcm',
      ciphertext: 'mock-ciphertext-base64',
      keyVersion: 'mock-v1',
      wrappedDataKey: 'mock-wrapped-key-base64',
    }),
    decrypt: jest.fn().mockResolvedValue('decrypted-password'),
  };
}

describe('TradingAccountsService', () => {
  let service: TradingAccountsService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;
  let encryption: ReturnType<typeof createMockEncryption>;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    encryption = createMockEncryption();
    service = new TradingAccountsService(prisma, audit, encryption);
    jest.clearAllMocks();
  });

  describe('createAccount', () => {
    it('creates an account with encrypted credentials', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Deriv-Demo',
        isDemo: true,
        broker: { name: 'Deriv', status: 'ACTIVE' },
      });
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);

      const mockTx = {
        tradingAccount: {
          create: jest.fn().mockResolvedValue({
            id: 'account-1',
            accountNumber: '12345',
            accountLabel: 'My Demo',
            status: 'PENDING',
            createdAt: new Date(),
          }),
        },
        tradingAccountCredential: {
          create: jest.fn().mockResolvedValue({}),
        },
      };
      (prisma.$transaction as jest.Mock).mockImplementation(
        async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx),
      );

      const result = await service.createAccount('user-1', {
        brokerServerId: 'server-1',
        accountNumber: '12345',
        accountLabel: 'My Demo',
        password: 'trading-password-123',
      });

      expect(result.id).toBe('account-1');
      expect(result.accountNumber).toBe('12345');
      expect(encryption.encrypt).toHaveBeenCalledWith(
        'trading-password-123',
        expect.objectContaining({ purpose: 'trading', tenantId: 'user-1' }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'TRADING_ACCOUNT_CREATED',
          actorUserId: 'user-1',
          targetOwnerUserId: 'user-1',
          outcome: 'SUCCEEDED',
        }),
        expect.anything(),
      );
    });

    it('rejects non-existent broker server', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(
        service.createAccount('user-1', {
          brokerServerId: 'invalid',
          accountNumber: '12345',
          password: 'pass',
        }),
      ).rejects.toThrow('Broker server not found');
    });

    it('rejects non-demo servers', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        isDemo: false,
        broker: { status: 'ACTIVE' },
      });

      await expect(
        service.createAccount('user-1', {
          brokerServerId: 'server-1',
          accountNumber: '12345',
          password: 'pass',
        }),
      ).rejects.toThrow('Only the Deriv-Demo MT5 server is supported');
    });

    it('rejects demo servers that are not the curated Deriv server', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Other-Demo',
        isDemo: true,
        broker: { name: 'Other Broker', status: 'ACTIVE' },
      });

      await expect(
        service.createAccount('user-1', {
          brokerServerId: 'server-1',
          accountNumber: '12345',
          password: 'pass',
        }),
      ).rejects.toThrow('Only the Deriv-Demo MT5 server is supported');
    });

    it('rejects an inactive broker even when the server is marked demo', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Deriv-Demo',
        isDemo: true,
        broker: { name: 'Deriv', status: 'INACTIVE' },
      });

      await expect(
        service.createAccount('user-1', {
          brokerServerId: 'server-1',
          accountNumber: '12345',
          password: 'pass',
        }),
      ).rejects.toThrow('Only the Deriv-Demo MT5 server is supported');
    });

    it('rejects duplicate account number for same user', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Deriv-Demo',
        isDemo: true,
        broker: { name: 'Deriv', status: 'ACTIVE' },
      });
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'existing',
      });

      await expect(
        service.createAccount('user-1', {
          brokerServerId: 'server-1',
          accountNumber: '12345',
          password: 'pass',
        }),
      ).rejects.toThrow('Account number already registered');
    });

    it('enforces userId isolation: different user can use same account number', async () => {
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Deriv-Demo',
        isDemo: true,
        broker: { name: 'Deriv', status: 'ACTIVE' },
      });
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);

      const mockTx = {
        tradingAccount: {
          create: jest.fn().mockResolvedValue({ id: 'a2', accountNumber: '12345' }),
        },
        tradingAccountCredential: { create: jest.fn().mockResolvedValue({}) },
      };
      (prisma.$transaction as jest.Mock).mockImplementation(
        async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx),
      );

      const result = await service.createAccount('user-2', {
        brokerServerId: 'server-1',
        accountNumber: '12345',
        password: 'other-pass',
      });

      expect(result.id).toBe('a2');
    });
  });

  describe('listAccounts', () => {
    it('lists only non-removed accounts for the user', async () => {
      (prisma.tradingAccount.findMany as jest.Mock).mockResolvedValue([
        { id: 'a1', accountNumber: '1', status: 'ACTIVE' },
      ]);

      const accounts = await service.listAccounts('user-1');

      expect(accounts).toHaveLength(1);
      expect(prisma.tradingAccount.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            status: { not: 'REMOVED' },
          }),
        }),
      );
    });
  });

  describe('getAccount', () => {
    it('returns account details without password', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'user-1',
        accountNumber: '12345',
        accountLabel: 'My Account',
        status: 'ACTIVE',
        brokerServer: { id: 's1', name: 'Demo', broker: { name: 'ICMarkets' } },
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.getAccount('user-1', 'a1');

      expect(result.accountNumber).toBe('12345');
      expect(result).not.toHaveProperty('password');
    });

    it('answers a request for another trader account exactly as an absent one', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'other-user',
      });
      const foreign = await refusal(() => service.getAccount('user-1', 'a1'));

      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);
      const absent = await refusal(() => service.getAccount('user-1', 'a1'));

      expect(foreign).toEqual(absent);
    });

    it('throws on non-existent account', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.getAccount('user-1', 'nonexistent')).rejects.toThrow(
        'Trading account not found',
      );
    });
  });

  describe('replaceCredentials', () => {
    it('replaces existing credential', async () => {
      const mockCredential = { id: 'cred-1' };
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'user-1',
        credential: mockCredential,
      });
      (encryption.encrypt as jest.Mock).mockResolvedValue({
        algorithm: 'aes-256-gcm',
        ciphertext: 'new-ciphertext',
        keyVersion: 'mock-v1',
        wrappedDataKey: 'new-wrapped-key',
      });
      (prisma.tradingAccountCredential.update as jest.Mock).mockResolvedValue({});

      await service.replaceCredentials('user-1', 'a1', { password: 'new-password' });

      expect(encryption.encrypt).toHaveBeenCalledWith('new-password', expect.any(Object));
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TRADING_ACCOUNT_CREDENTIAL_REPLACED' }),
        expect.anything(),
      );
    });

    it('creates credential if none existed', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'user-1',
        credential: null,
      });
      (encryption.encrypt as jest.Mock).mockResolvedValue({
        algorithm: 'aes-256-gcm',
        ciphertext: 'cipher',
        keyVersion: 'mock-v1',
        wrappedDataKey: 'wrapped',
      });
      (prisma.tradingAccountCredential.create as jest.Mock).mockResolvedValue({});

      await service.replaceCredentials('user-1', 'a1', { password: 'new-password' });

      expect(prisma.tradingAccountCredential.create).toHaveBeenCalled();
    });

    it('enforces ownership on credential replacement', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'other-user',
      });
      const replace = () => service.replaceCredentials('user-1', 'a1', { password: 'pass' });
      const foreign = await refusal(replace);

      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);
      const absent = await refusal(replace);

      expect(foreign).toEqual(absent);
      expect(encryption.encrypt).not.toHaveBeenCalled();
    });
  });

  describe('removeAccount', () => {
    it('marks account as REMOVED', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'user-1',
      });
      (prisma.tradingAccount.update as jest.Mock).mockResolvedValue({});

      await service.removeAccount('user-1', 'a1');

      expect(prisma.tradingAccount.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'a1' },
          data: expect.objectContaining({
            status: 'REMOVED',
            verificationStatus: 'STALE',
          }),
        }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TRADING_ACCOUNT_REMOVED' }),
        expect.anything(),
      );
    });

    it('answers a removal of another trader account exactly as an absent one', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        userId: 'other-user',
      });
      const foreign = await refusal(() => service.removeAccount('user-1', 'a1'));

      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);
      const absent = await refusal(() => service.removeAccount('user-1', 'a1'));

      expect(foreign).toEqual(absent);
      expect(prisma.tradingAccount.update).not.toHaveBeenCalled();
    });
  });
});
