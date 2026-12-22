import { DeviceService } from '../src/device/device.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';

function createMockPrisma(): PrismaClient {
  const prisma = {
    device: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    userSession: {
      updateMany: jest.fn(),
    },
    refreshToken: {
      updateMany: jest.fn(),
    },
  };
  return {
    ...prisma,
    // An interactive transaction runs against the same mocks. A batch is
    // only recorded: its statements are Prisma promises, not functions.
    $transaction: jest.fn(async (statements: unknown) => {
      if (typeof statements !== 'function') return [];
      return (statements as (tx: unknown) => Promise<unknown>)(prisma);
    }),
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return {
    append: jest.fn().mockResolvedValue('audit-id'),
  };
}

const session = 'session-1';

describe('DeviceService', () => {
  let service: DeviceService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    service = new DeviceService(prisma, audit);
  });

  describe('registerDevice', () => {
    it('creates and activates a new device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.device.create as jest.Mock).mockResolvedValue({
        id: 'device-1',
        status: 'ACTIVE',
        deviceLabel: 'My Phone',
      });

      const result = await service.registerDevice(
        'user-1',
        {
          platform: 'android',
          deviceLabel: 'My Phone',
        },
        session,
      );

      expect(result.id).toBe('device-1');
      expect(result.status).toBe('ACTIVE');
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DEVICE_BOUND' }),
      );
    });

    it('binds the session that registered the device to it', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.device.create as jest.Mock).mockResolvedValue({ id: 'device-1' });

      await service.registerDevice('user-1', { platform: 'android' }, session);

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: { id: session, userId: 'user-1', revokedAt: null },
        data: { deviceId: 'device-1' },
      });
    });

    it('binds the session in the same transaction as the device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.device.create as jest.Mock).mockResolvedValue({ id: 'device-1' });

      await service.registerDevice('user-1', { platform: 'android' }, session);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.device.create).toHaveBeenCalledTimes(1);
    });

    it('binds no session when the device cannot be saved', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.device.create as jest.Mock).mockRejectedValue(new Error('storage'));

      await expect(
        service.registerDevice('user-1', { platform: 'android' }, session),
      ).rejects.toThrow('storage');

      expect(prisma.userSession.updateMany).not.toHaveBeenCalled();
      expect(audit.append).not.toHaveBeenCalled();
    });

    it('rejects when user already has active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'existing',
        status: 'ACTIVE',
      });

      await expect(
        service.registerDevice('user-1', { platform: 'android' }, session),
      ).rejects.toThrow('User already has an active device');

      expect(prisma.device.create).not.toHaveBeenCalled();
      expect(prisma.userSession.updateMany).not.toHaveBeenCalled();
    });

    it('updates pending device instead of creating new', async () => {
      (prisma.device.findFirst as jest.Mock)
        .mockResolvedValueOnce(null) // no active
        .mockResolvedValueOnce({ id: 'pending-1', status: 'PENDING' }); // pending exists
      (prisma.device.update as jest.Mock).mockResolvedValue({
        id: 'pending-1',
        status: 'ACTIVE',
        deviceLabel: null,
      });

      const result = await service.registerDevice(
        'user-1',
        {
          platform: 'android',
        },
        session,
      );

      expect(result.id).toBe('pending-1');
      expect(prisma.device.update).toHaveBeenCalled();
      expect(prisma.device.create).not.toHaveBeenCalled();
    });

    it('binds the session to an activated pending device', async () => {
      (prisma.device.findFirst as jest.Mock)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'pending-1', status: 'PENDING' });
      (prisma.device.update as jest.Mock).mockResolvedValue({ id: 'pending-1' });

      await service.registerDevice('user-1', { platform: 'android' }, session);

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: { id: session, userId: 'user-1', revokedAt: null },
        data: { deviceId: 'pending-1' },
      });
    });
  });

  describe('getCurrentDevice', () => {
    it('returns active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'd1',
        platform: 'android',
        deviceLabel: 'Phone',
        appVersion: '1.0',
        osVersion: '14',
        status: 'ACTIVE',
        boundAt: new Date(),
        lastSeenAt: null,
      });

      const device = await service.getCurrentDevice('user-1');
      expect(device).toBeDefined();
      expect(device?.id).toBe('d1');
    });

    it('returns null when no active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

      const device = await service.getCurrentDevice('user-1');
      expect(device).toBeNull();
    });
  });

  describe('renameDevice', () => {
    it('renames active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'd1',
        status: 'ACTIVE',
      });
      (prisma.device.update as jest.Mock).mockResolvedValue({
        id: 'd1',
        deviceLabel: 'New Label',
      });

      const result = await service.renameDevice('user-1', {
        deviceLabel: 'New Label',
      });

      expect(result.deviceLabel).toBe('New Label');
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DEVICE_RENAMED' }),
      );
    });

    it('throws when no active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(service.renameDevice('user-1', { deviceLabel: 'x' })).rejects.toThrow(
        'No active device found',
      );
    });
  });

  // A revocation ends every session bound to the device and the session
  // asking for it. The asking session is the device's own even when it was
  // opened before the device was registered, which is how a first login goes.
  describe('revokeDevice', () => {
    beforeEach(() => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'd1',
        status: 'ACTIVE',
      });
      (prisma.device.update as jest.Mock).mockResolvedValue({});
      (prisma.userSession.updateMany as jest.Mock).mockResolvedValue({ count: 2 });
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({ count: 2 });
    });

    it('revokes device and all associated sessions', async () => {
      await service.revokeDevice('user-1', session);

      expect(prisma.device.update).toHaveBeenCalledWith({
        where: { id: 'd1' },
        data: { status: 'REVOKED', revokedAt: expect.any(Date) },
      });
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DEVICE_REVOKED' }),
      );
    });

    it('throws when no active device and writes nothing', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(service.revokeDevice('user-1', session)).rejects.toThrow(
        'No active device found',
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(audit.append).not.toHaveBeenCalled();
    });

    it('ends every session bound to the device and the one asking', async () => {
      await service.revokeDevice('user-1', session);

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          OR: [{ deviceId: 'd1' }, { id: session }],
          revokedAt: null,
        },
        data: { revokedAt: expect.any(Date), revokeReason: 'DEVICE_REVOKED' },
      });
    });

    it('revokes the refresh tokens of exactly those sessions', async () => {
      await service.revokeDevice('user-1', session);

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          session: { userId: 'user-1', OR: [{ deviceId: 'd1' }, { id: session }] },
          revokedAt: null,
        },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('saves the device, the sessions and the tokens in one transaction', async () => {
      await service.revokeDevice('user-1', session);

      const transactions = (prisma.$transaction as jest.Mock).mock.calls;
      expect(transactions).toHaveLength(1);
      expect(transactions[0]?.[0]).toHaveLength(3);
    });
  });
});
