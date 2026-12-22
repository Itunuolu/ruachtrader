jest.mock('@ruach/auth', () => ({
  hashPassword: jest.fn().mockResolvedValue('$argon2id$v=19$m=65536$t=3$p=1$mockhash'),
  verifyPassword: jest.fn(),
  generateToken: jest.fn().mockReturnValue('a'.repeat(96)),
  hashToken: jest.fn().mockReturnValue('b'.repeat(64)),
}));

import { IdentityService } from '../src/identity/identity.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { JwtService } from '@nestjs/jwt';
import type { AuditSink } from '@ruach/audit';
import * as auth from '@ruach/auth';
import type { VerificationEmailSender } from '../src/identity/verification-email.sender';

function createMockPrisma(): PrismaClient {
  const client = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    traderProfile: {
      create: jest.fn(),
    },
    emailVerificationToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    device: {
      upsert: jest.fn(),
      findFirst: jest.fn(),
    },
    userSession: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(async (operations: unknown[] | ((tx: unknown) => Promise<unknown>)) => {
      if (typeof operations === 'function') {
        return operations(client);
      }
      const results = [];
      for (const fn of operations) {
        if (typeof fn === 'function') {
          results.push(await fn());
        }
      }
      return results;
    }),
  } as unknown as PrismaClient;
  return client;
}

function createMockJwt(): JwtService {
  return {
    sign: jest.fn().mockReturnValue('mock-access-token'),
  } as unknown as JwtService;
}

function createMockAudit(): AuditSink {
  return {
    append: jest.fn().mockResolvedValue('audit-id'),
  };
}

function createMockVerificationEmailSender(): VerificationEmailSender {
  return {
    send: jest.fn().mockResolvedValue(undefined),
  } as unknown as VerificationEmailSender;
}

describe('IdentityService', () => {
  let service: IdentityService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let jwt: ReturnType<typeof createMockJwt>;
  let audit: ReturnType<typeof createMockAudit>;
  let verificationEmailSender: ReturnType<typeof createMockVerificationEmailSender>;

  beforeEach(() => {
    prisma = createMockPrisma();
    jwt = createMockJwt();
    audit = createMockAudit();
    verificationEmailSender = createMockVerificationEmailSender();
    service = new IdentityService(prisma, jwt, audit, verificationEmailSender);
    process.env['MAX_FAILED_LOGIN_ATTEMPTS'] = '5';
    process.env['LOCKOUT_DURATION_MINUTES'] = '15';
    process.env['REFRESH_TOKEN_EXPIRY_DAYS'] = '30';
    jest.clearAllMocks();
  });

  describe('device workspace bootstrap', () => {
    it('creates an active device-scoped session without a password', async () => {
      const mockUser = {
        id: 'workspace-user',
        emailNormalized: `device-${'b'.repeat(64)}@workspace.ruachtrader.local`,
        emailDisplay: `device-${'b'.repeat(64)}@workspace.ruachtrader.local`,
        passwordHash: null,
        status: 'ACTIVE',
        role: 'TRADER',
      };
      (prisma.user.upsert as jest.Mock).mockResolvedValue(mockUser);
      (prisma.device.upsert as jest.Mock).mockResolvedValue({
        id: 'workspace-device',
      });
      (prisma.userSession.create as jest.Mock).mockResolvedValue({
        id: 'workspace-session',
      });
      (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});

      const result = await service.bootstrapDeviceWorkspace({
        installationSecret: 'a'.repeat(64),
      });

      expect(result.accessToken).toBe('mock-access-token');
      expect(prisma.user.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            passwordHash: null,
            status: 'ACTIVE',
          }),
        }),
      );
      expect(prisma.userSession.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'workspace-user',
          deviceId: 'workspace-device',
          sessionType: 'DEVICE_WORKSPACE',
        }),
      });
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DEVICE_WORKSPACE_BOOTSTRAPPED',
          targetOwnerUserId: 'workspace-user',
        }),
      );
    });

    it('rejects a disabled device workspace', async () => {
      (prisma.user.upsert as jest.Mock).mockResolvedValue({
        id: 'workspace-user',
        status: 'DISABLED',
        role: 'TRADER',
      });

      await expect(
        service.bootstrapDeviceWorkspace({
          installationSecret: 'a'.repeat(64),
        }),
      ).rejects.toThrow('Device workspace is unavailable');
      expect(prisma.device.upsert).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('returns tokens on valid credentials', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(true);
      const mockUser = {
        id: 'user-1',
        emailNormalized: 'test@example.com',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.user.update as jest.Mock).mockResolvedValue(mockUser);
      (prisma.userSession.create as jest.Mock).mockResolvedValue({
        id: 'session-1',
      });
      (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});

      const result = await service.login({
        email: 'test@example.com',
        password: 'correct',
      });

      expect(result.accessToken).toBe('mock-access-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.expiresIn).toBe(900);
      expect(jwt.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'user-1',
          role: 'TRADER',
          sessionId: 'session-1',
          type: 'access',
        }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'LOGIN_SUCCEEDED' }),
      );
    });

    it('rejects invalid password', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(false);
      const mockUser = {
        id: 'user-1',
        emailNormalized: 'test@example.com',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.user.update as jest.Mock).mockResolvedValue({});

      await expect(service.login({ email: 'test@example.com', password: 'wrong' })).rejects.toThrow(
        'Invalid credentials',
      );

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'LOGIN_FAILED' }),
      );
    });

    it('rejects non-existent email with generic error', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(
        service.login({ email: 'unknown@example.com', password: 'pass' }),
      ).rejects.toThrow('Invalid credentials');
    });

    it('rejects locked account', async () => {
      const futureDate = new Date(Date.now() + 60000);
      const mockUser = {
        id: 'user-1',
        passwordHash: 'hash',
        status: 'LOCKED',
        failedLoginCount: 5,
        lockedUntil: futureDate,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await expect(service.login({ email: 'test@example.com', password: 'pass' })).rejects.toThrow(
        'Account is temporarily locked',
      );
    });

    it('rejects disabled account with generic error', async () => {
      const mockUser = {
        id: 'user-1',
        passwordHash: 'hash',
        status: 'DISABLED',
        failedLoginCount: 0,
        lockedUntil: null,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);

      await expect(service.login({ email: 'test@example.com', password: 'pass' })).rejects.toThrow(
        'Invalid credentials',
      );
    });

    // A session is bound to a device only when the login names an active
    // device of the signed-in account. The device is what revoking that
    // device ends the session by, so a name that is not this account's
    // active device is refused rather than written to the session.
    describe('the device a session is bound to', () => {
      const activeUser = {
        id: 'user-1',
        emailNormalized: 'test@example.com',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null,
        role: 'TRADER',
      };

      beforeEach(() => {
        (auth.verifyPassword as jest.Mock).mockResolvedValue(true);
        (prisma.user.findUnique as jest.Mock).mockResolvedValue(activeUser);
        (prisma.user.update as jest.Mock).mockResolvedValue(activeUser);
        (prisma.userSession.create as jest.Mock).mockResolvedValue({ id: 'session-1' });
        (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});
      });

      it('binds the session to the account device the login names', async () => {
        (prisma.device.findFirst as jest.Mock).mockResolvedValue({ id: 'device-1' });

        await service.login({
          email: 'test@example.com',
          password: 'correct',
          deviceId: 'device-1',
        });

        expect(prisma.device.findFirst).toHaveBeenCalledWith({
          where: { id: 'device-1', userId: 'user-1', status: 'ACTIVE' },
          select: { id: true },
        });
        expect(prisma.userSession.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ userId: 'user-1', deviceId: 'device-1' }),
        });
        expect(audit.append).toHaveBeenCalledWith(
          expect.objectContaining({ action: 'LOGIN_SUCCEEDED', deviceId: 'device-1' }),
        );
      });

      it('refuses a device that is not an active device of the account', async () => {
        (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

        await expect(
          service.login({ email: 'test@example.com', password: 'correct', deviceId: 'device-1' }),
        ).rejects.toThrow('Device is not active for this account');

        expect(prisma.userSession.create).not.toHaveBeenCalled();
        expect(prisma.refreshToken.create).not.toHaveBeenCalled();
        expect(jwt.sign).not.toHaveBeenCalled();
      });

      it('records the refusal without counting a wrong password', async () => {
        (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

        await expect(
          service.login({ email: 'test@example.com', password: 'correct', deviceId: 'device-1' }),
        ).rejects.toThrow();

        expect(audit.append).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'LOGIN_FAILED',
            outcome: 'FAILED',
            reasonCode: 'DEVICE_NOT_ACTIVE',
          }),
        );
        const counts = (prisma.user.update as jest.Mock).mock.calls.map(
          (call: [{ data: { failedLoginCount: number } }]) => call[0]?.data.failedLoginCount,
        );
        expect(counts).toEqual([0]);
      });

      it('opens a session with no device when the login names none', async () => {
        await service.login({ email: 'test@example.com', password: 'correct' });

        expect(prisma.device.findFirst).not.toHaveBeenCalled();
        const data = (prisma.userSession.create as jest.Mock).mock.calls[0]?.[0]?.data as Record<
          string,
          unknown
        >;
        expect(data).not.toHaveProperty('deviceId');
      });
    });
  });

  describe('account lockout', () => {
    it('locks account after max failed attempts', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(false);
      const mockUser = {
        id: 'user-1',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 4,
        lockedUntil: null,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.user.update as jest.Mock).mockResolvedValue({});

      await expect(service.login({ email: 'test@example.com', password: 'wrong' })).rejects.toThrow(
        'Invalid credentials',
      );

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.objectContaining({
          failedLoginCount: 5,
          status: 'LOCKED',
          lockedUntil: expect.any(Date),
        }),
      });
    });

    it('resets failed count on successful login', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(true);
      const mockUser = {
        id: 'user-1',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 3,
        lockedUntil: null,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.user.update as jest.Mock).mockResolvedValue(mockUser);
      (prisma.userSession.create as jest.Mock).mockResolvedValue({
        id: 'session-1',
      });
      (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});

      await service.login({ email: 'test@example.com', password: 'correct' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { failedLoginCount: 0 },
      });
    });

    it('unlocks locked account when lockout has expired and password is correct', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(true);
      const pastDate = new Date(Date.now() - 60000);
      const mockUser = {
        id: 'user-1',
        passwordHash: 'hash',
        status: 'LOCKED',
        failedLoginCount: 5,
        lockedUntil: pastDate,
        role: 'TRADER',
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(mockUser);
      (prisma.user.update as jest.Mock).mockResolvedValue(mockUser);
      (prisma.userSession.create as jest.Mock).mockResolvedValue({
        id: 'session-1',
      });
      (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});

      await service.login({ email: 'test@example.com', password: 'correct' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { status: 'ACTIVE', failedLoginCount: 0, lockedUntil: null },
      });
    });
  });

  describe('refresh token rotation', () => {
    it('consumes old token and issues new pair', async () => {
      const mockRefreshToken = {
        id: 'rt-1',
        sessionId: 'session-1',
        familyId: 'family-1',
        tokenHash: 'hash',
        consumedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86400000),
        session: {
          userId: 'user-1',
          revokedAt: null,
          user: { id: 'user-1', status: 'ACTIVE', role: 'TRADER' },
        },
      };
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(mockRefreshToken);
      (prisma.refreshToken.create as jest.Mock).mockResolvedValue({
        id: 'rt-2',
      });
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
      (prisma.refreshToken.update as jest.Mock).mockResolvedValue({});
      (prisma.userSession.update as jest.Mock).mockResolvedValue({});

      const result = await service.refresh({ refreshToken: 'old-token' });

      expect(result.accessToken).toBe('mock-access-token');
      expect(result.refreshToken).toBeDefined();
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'rt-1', consumedAt: null, revokedAt: null }),
          data: expect.objectContaining({ consumedAt: expect.any(Date) }),
        }),
      );
    });

    it('rejects invalid refresh token', async () => {
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.refresh({ refreshToken: 'nonexistent' })).rejects.toThrow(
        'Invalid refresh token',
      );
    });

    it('rejects expired refresh token', async () => {
      const mockRefreshToken = {
        id: 'rt-1',
        expiresAt: new Date(Date.now() - 1000),
        revokedAt: null,
        consumedAt: null,
        session: {
          userId: 'user-1',
          revokedAt: null,
          user: { status: 'ACTIVE' },
        },
      };
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(mockRefreshToken);

      await expect(service.refresh({ refreshToken: 'expired' })).rejects.toThrow(
        'Refresh token expired',
      );
    });

    it('rejects refresh for revoked session', async () => {
      const mockRefreshToken = {
        id: 'rt-1',
        expiresAt: new Date(Date.now() + 86400000),
        revokedAt: null,
        consumedAt: null,
        session: {
          userId: 'user-1',
          revokedAt: new Date(),
          user: { status: 'ACTIVE' },
        },
      };
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(mockRefreshToken);

      await expect(service.refresh({ refreshToken: 'token' })).rejects.toThrow('Session revoked');
    });
  });

  describe('refresh token reuse detection', () => {
    it('revokes entire family on consumed token reuse', async () => {
      const mockRefreshToken = {
        id: 'rt-1',
        sessionId: 'session-1',
        familyId: 'family-1',
        expiresAt: new Date(Date.now() + 86400000),
        revokedAt: new Date(),
        consumedAt: new Date(),
        session: {
          userId: 'user-1',
          revokedAt: null,
          user: { status: 'ACTIVE' },
        },
      };
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(mockRefreshToken);
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({});
      (prisma.userSession.updateMany as jest.Mock).mockResolvedValue({});

      await expect(service.refresh({ refreshToken: 'reused-token' })).rejects.toThrow(
        'Invalid refresh token',
      );

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          outcome: 'REJECTED',
        }),
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { familyId: 'family-1', revokedAt: null },
        }),
      );
    });

    it('revokes the family when a concurrent rotation wins the consume race', async () => {
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
        id: 'rt-1',
        sessionId: 'session-1',
        familyId: 'family-1',
        consumedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000),
        session: {
          userId: 'user-1',
          revokedAt: null,
          user: { id: 'user-1', status: 'ACTIVE', role: 'TRADER' },
        },
      });
      (prisma.refreshToken.updateMany as jest.Mock)
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValue({ count: 1 });
      (prisma.userSession.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

      await expect(service.refresh({ refreshToken: 'raced-token' })).rejects.toThrow(
        'Invalid refresh token',
      );

      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'REFRESH_TOKEN_REUSE_DETECTED' }),
      );
    });
  });

  describe('registration', () => {
    it('creates user and trader profile', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user.create as jest.Mock).mockResolvedValue({
        id: 'user-new',
        emailDisplay: 'new@example.com',
      });
      (prisma.traderProfile.create as jest.Mock).mockResolvedValue({});
      (prisma.emailVerificationToken.create as jest.Mock).mockResolvedValue({});

      const result = await service.register({
        email: 'new@example.com',
        password: 'ValidPass123!',
        displayName: 'Trader',
      });

      expect(result.userId).toBe('user-new');
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            emailNormalized: 'new@example.com',
            role: 'TRADER',
            status: 'PENDING_VERIFICATION',
          }),
        }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_REGISTERED' }),
      );
      expect(verificationEmailSender.send).toHaveBeenCalledWith(
        'new@example.com',
        expect.any(String),
      );
    });

    it('rejects duplicate email', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'existing' });

      await expect(
        service.register({
          email: 'taken@example.com',
          password: 'ValidPass123!',
        }),
      ).rejects.toThrow('Email already registered');
    });
  });

  describe('email verification', () => {
    it('consumes the token and activates the pending user transactionally', async () => {
      const expiresAt = new Date(Date.now() + 60_000);
      (prisma.emailVerificationToken.findUnique as jest.Mock).mockResolvedValue({
        id: 'verification-1',
        userId: 'user-1',
        tokenHash: 'hash',
        expiresAt,
        consumedAt: null,
        user: {
          id: 'user-1',
          status: 'PENDING_VERIFICATION',
          emailVerifiedAt: null,
        },
      });
      (prisma.emailVerificationToken.updateMany as jest.Mock)
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      (prisma.user.update as jest.Mock).mockResolvedValue({});

      await service.verifyEmail({ token: 'valid-code' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          emailVerifiedAt: expect.any(Date),
          status: 'ACTIVE',
        },
      });
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'EMAIL_VERIFIED',
          actorUserId: 'user-1',
          outcome: 'SUCCEEDED',
        }),
      );
    });

    it('rejects an expired verification token without changing the user', async () => {
      (prisma.emailVerificationToken.findUnique as jest.Mock).mockResolvedValue({
        id: 'verification-1',
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 1),
        consumedAt: null,
        user: {
          id: 'user-1',
          status: 'PENDING_VERIFICATION',
          emailVerifiedAt: null,
        },
      });

      await expect(service.verifyEmail({ token: 'expired-code' })).rejects.toThrow(
        'Invalid or expired verification code',
      );

      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'EMAIL_VERIFICATION_FAILED',
          outcome: 'REJECTED',
        }),
      );
    });

    it('rejects a concurrently consumed verification token', async () => {
      (prisma.emailVerificationToken.findUnique as jest.Mock).mockResolvedValue({
        id: 'verification-1',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
        user: {
          id: 'user-1',
          status: 'PENDING_VERIFICATION',
          emailVerifiedAt: null,
        },
      });
      (prisma.emailVerificationToken.updateMany as jest.Mock).mockResolvedValue({
        count: 0,
      });

      await expect(service.verifyEmail({ token: 'replayed-code' })).rejects.toThrow(
        'Invalid or expired verification code',
      );

      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes session and refresh tokens', async () => {
      (prisma.userSession.findFirst as jest.Mock).mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
      });
      (prisma.userSession.update as jest.Mock).mockResolvedValue({});
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({});

      await service.logout('user-1', 'session-1');

      expect(audit.append).toHaveBeenCalledWith(expect.objectContaining({ action: 'LOGOUT' }));
    });

    it('rejects revoking another user session', async () => {
      (prisma.userSession.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(service.logout('user-1', 'other-session')).rejects.toThrow();
    });
  });

  describe('session revocation', () => {
    it('revokes specific session', async () => {
      (prisma.userSession.findFirst as jest.Mock).mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
      });
      (prisma.userSession.update as jest.Mock).mockResolvedValue({});
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({});

      await service.revokeSession('user-1', 'session-1');

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SESSION_REVOKED' }),
      );
    });
  });

  describe('audit events', () => {
    it('creates audit event on successful registration', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user.create as jest.Mock).mockResolvedValue({
        id: 'u1',
        emailDisplay: 'a@b.com',
      });
      (prisma.traderProfile.create as jest.Mock).mockResolvedValue({});
      (prisma.emailVerificationToken.create as jest.Mock).mockResolvedValue({});

      await service.register({
        email: 'a@b.com',
        password: 'ValidPass123!',
      });

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'USER_REGISTERED',
          actorType: 'SYSTEM',
          outcome: 'ACCEPTED',
        }),
      );
    });

    it('creates audit event on failed login', async () => {
      (auth.verifyPassword as jest.Mock).mockResolvedValue(false);
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u1',
        passwordHash: 'hash',
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null,
      });
      (prisma.user.update as jest.Mock).mockResolvedValue({});

      await expect(service.login({ email: 'a@b.com', password: 'wrong' })).rejects.toThrow(
        'Invalid credentials',
      );

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'LOGIN_FAILED',
          outcome: 'FAILED',
        }),
      );
    });
  });

  describe('listSessions', () => {
    it('returns only non-revoked sessions', async () => {
      (prisma.userSession.findMany as jest.Mock).mockResolvedValue([
        { id: 's1', createdAt: new Date(), lastSeenAt: new Date() },
      ]);

      const sessions = await service.listSessions('user-1');
      expect(sessions).toHaveLength(1);
    });
  });

  describe('password reset', () => {
    it('returns success even for non-existent email', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(
        service.requestPasswordReset({ email: 'nobody@example.com' }),
      ).resolves.toBeUndefined();
    });

    it('creates audit event for password reset request', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'u1' });

      await service.requestPasswordReset({ email: 'a@b.com' });

      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PASSWORD_RESET_REQUESTED' }),
      );
    });
  });
});
