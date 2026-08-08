import { CredentialAccessService } from '../src/trading-accounts/credential-access.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { EncryptionProvider } from '@ruach/encryption' with { 'resolution-mode': 'import' };

function createMockPrisma(): PrismaClient {
  const prisma = {
    tradingAccount: {
      findUnique: jest.fn(),
    },
    tradingAccountCredential: {
      findUnique: jest.fn(),
    },
    tradingAccountCredentialAccessGrant: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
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
    encrypt: jest.fn(),
    decrypt: jest.fn().mockResolvedValue('plaintext-password'),
  };
}

describe('CredentialAccessService', () => {
  let service: CredentialAccessService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;
  let encryption: ReturnType<typeof createMockEncryption>;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    encryption = createMockEncryption();
    service = new CredentialAccessService(prisma, audit, encryption);
    jest.clearAllMocks();
  });

  describe('requestAccess', () => {
    it('creates a time-limited access grant', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'account-1',
        userId: 'trader-1',
        credential: { id: 'cred-1', keyVersion: 'mock-v1' },
        deployments: [{ id: 'deployment-1' }],
      });
      (prisma.tradingAccountCredentialAccessGrant.create as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        expiresAt: new Date(Date.now() + 300000),
      });

      const result = await service.requestAccess('terminal-agent-1', 'account-1', 'operation-uuid');

      expect(result.grantId).toBe('grant-1');
      expect(result.expiresAt).toBeDefined();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CREDENTIAL_ACCESS_GRANTED',
          actorType: 'MACHINE',
          targetOwnerUserId: 'trader-1',
        }),
        expect.anything(),
      );
    });

    it('rejects non-existent account', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.requestAccess('agent-1', 'invalid', 'op-1')).rejects.toThrow(
        'Trading account not found',
      );
    });

    it('rejects account without credentials', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'account-1',
        credential: null,
        deployments: [{ id: 'deployment-1' }],
      });

      await expect(service.requestAccess('agent-1', 'account-1', 'op-1')).rejects.toThrow(
        'No credentials set for this account',
      );
    });

    it('rejects credential grants for an unassigned terminal agent', async () => {
      (prisma.tradingAccount.findUnique as jest.Mock).mockResolvedValue({
        id: 'account-1',
        userId: 'trader-1',
        credential: { id: 'cred-1', keyVersion: 'mock-v1' },
        deployments: [],
      });

      await expect(
        service.requestAccess('unassigned-agent', 'account-1', 'operation-uuid'),
      ).rejects.toThrow('Trading account not found');
      expect(prisma.tradingAccountCredentialAccessGrant.create).not.toHaveBeenCalled();
    });
  });

  describe('consumeGrant', () => {
    it('returns decrypted password and marks grant consumed', async () => {
      const futureDate = new Date(Date.now() + 60000);
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: futureDate,
        operationId: 'op-1',
        credential: {
          id: 'cred-1',
          algorithm: 'aes-256-gcm',
          encryptedPassword: 'base64-ciphertext',
          keyVersion: 'mock-v1',
          wrappedDataKey: Buffer.from('base64-key'),
          tradingAccount: { userId: 'trader-1' },
        },
      });
      (prisma.tradingAccountCredentialAccessGrant.update as jest.Mock).mockResolvedValue({});
      (prisma.tradingAccountCredentialAccessGrant.updateMany as jest.Mock).mockResolvedValue({
        count: 1,
      });

      const result = await service.consumeGrant('agent-1', 'grant-1');

      expect(result.password).toBe('plaintext-password');
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREDENTIAL_ACCESS_CONSUMED' }),
      );
    });

    it('rejects grant belonging to different agent', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'other-agent',
        credential: { tradingAccount: { userId: 'trader-1' } },
      });

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'This grant belongs to a different terminal agent',
      );
    });

    it('rejects already consumed grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: new Date(),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60000),
        credential: { tradingAccount: { userId: 'trader-1' } },
      });

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'Grant already consumed',
      );
    });

    it('rejects revoked grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000),
        credential: { tradingAccount: { userId: 'trader-1' } },
      });

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'Grant has been revoked',
      );
    });

    it('rejects expired grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() - 1000),
        credential: { tradingAccount: { userId: 'trader-1' } },
      });

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow('Grant has expired');
    });

    it('does not expose credentials in audit log', async () => {
      const futureDate = new Date(Date.now() + 60000);
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: futureDate,
        operationId: 'op-1',
        credential: {
          id: 'cred-1',
          algorithm: 'aes-256-gcm',
          encryptedPassword: 'base64-ciphertext',
          keyVersion: 'mock-v1',
          wrappedDataKey: Buffer.from('base64-key'),
          tradingAccount: { userId: 'trader-1' },
        },
      });
      (prisma.tradingAccountCredentialAccessGrant.update as jest.Mock).mockResolvedValue({});
      (prisma.tradingAccountCredentialAccessGrant.updateMany as jest.Mock).mockResolvedValue({
        count: 1,
      });

      await service.consumeGrant('agent-1', 'grant-1');

      const auditCalls = (audit.append as jest.Mock).mock.calls;
      for (const call of auditCalls) {
        const event = call[0] as Record<string, unknown>;
        expect(JSON.stringify(event)).not.toContain('plaintext-password');
        expect(JSON.stringify(event)).not.toContain('base64-ciphertext');
      }
    });

    it('audits decryption failure without exposing ciphertext or provider errors', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        operationId: 'op-1',
        credential: {
          id: 'cred-1',
          algorithm: 'aes-256-gcm',
          encryptedPassword: 'sensitive-ciphertext',
          keyVersion: 'key-v1',
          wrappedDataKey: Buffer.from('sensitive-wrapped-key'),
          tradingAccount: { userId: 'trader-1' },
        },
      });
      (prisma.tradingAccountCredentialAccessGrant.updateMany as jest.Mock).mockResolvedValue({
        count: 1,
      });
      (encryption.decrypt as jest.Mock).mockRejectedValue(new Error('provider-secret-detail'));

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'Credential could not be released',
      );

      const failure = (audit.append as jest.Mock).mock.calls.at(-1)?.[0];
      expect(failure).toEqual(
        expect.objectContaining({
          action: 'CREDENTIAL_DECRYPT_FAILED',
          outcome: 'FAILED',
          reasonCode: 'DECRYPTION_FAILED',
        }),
      );
      expect(JSON.stringify(failure)).not.toContain('sensitive-ciphertext');
      expect(JSON.stringify(failure)).not.toContain('provider-secret-detail');
    });

    it('rejects a concurrent second consume before decryption', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        operationId: 'op-1',
        credential: {
          id: 'cred-1',
          algorithm: 'aes-256-gcm',
          encryptedPassword: 'ciphertext',
          keyVersion: 'key-v1',
          wrappedDataKey: Buffer.from('wrapped-key'),
          tradingAccount: { userId: 'trader-1' },
        },
      });
      (prisma.tradingAccountCredentialAccessGrant.updateMany as jest.Mock).mockResolvedValue({
        count: 0,
      });

      await expect(service.consumeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'Grant is no longer available',
      );
      expect(encryption.decrypt).not.toHaveBeenCalled();
    });
  });

  describe('revokeGrant', () => {
    it('revokes an active grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: null,
      });
      (prisma.tradingAccountCredentialAccessGrant.update as jest.Mock).mockResolvedValue({});

      await service.revokeGrant('agent-1', 'grant-1');

      expect(prisma.tradingAccountCredentialAccessGrant.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'grant-1' },
          data: { revokedAt: expect.any(Date) },
        }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREDENTIAL_ACCESS_REVOKED' }),
        expect.anything(),
      );
    });

    it('rejects revoking another agents grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'other-agent',
      });

      await expect(service.revokeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'This grant belongs to a different terminal agent',
      );
    });

    it('rejects revoking consumed grant', async () => {
      (prisma.tradingAccountCredentialAccessGrant.findUnique as jest.Mock).mockResolvedValue({
        id: 'grant-1',
        terminalAgentId: 'agent-1',
        consumedAt: new Date(),
      });

      await expect(service.revokeGrant('agent-1', 'grant-1')).rejects.toThrow(
        'Cannot revoke a consumed grant',
      );
    });
  });
});
