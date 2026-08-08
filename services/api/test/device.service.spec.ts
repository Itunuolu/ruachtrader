import { DeviceService } from '../src/device/device.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';

function createMockPrisma(): PrismaClient {
  return {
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
    $transaction: jest.fn(async (fns: unknown[]) => {
      const results = [];
      for (const fn of fns) {
        if (typeof fn === 'function') {
          results.push(await fn());
        }
      }
      return results;
    }),
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return {
    append: jest.fn().mockResolvedValue('audit-id'),
  };
}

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

      const result = await service.registerDevice('user-1', {
        platform: 'android',
        deviceLabel: 'My Phone',
      });

      expect(result.id).toBe('device-1');
      expect(result.status).toBe('ACTIVE');
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DEVICE_BOUND' }),
      );
    });

    it('rejects when user already has active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'existing',
        status: 'ACTIVE',
      });

      await expect(service.registerDevice('user-1', { platform: 'android' })).rejects.toThrow(
        'User already has an active device',
      );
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

      const result = await service.registerDevice('user-1', {
        platform: 'android',
      });

      expect(result.id).toBe('pending-1');
      expect(prisma.device.update).toHaveBeenCalled();
      expect(prisma.device.create).not.toHaveBeenCalled();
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

  describe('revokeDevice', () => {
    it('revokes device and all associated sessions', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'd1',
        status: 'ACTIVE',
      });
      (prisma.device.update as jest.Mock).mockResolvedValue({});
      (prisma.userSession.updateMany as jest.Mock).mockResolvedValue({});
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({});

      await service.revokeDevice('user-1');

      expect(prisma.device.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'd1' },
          data: expect.objectContaining({ status: 'REVOKED' }),
        }),
      );
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DEVICE_REVOKED' }),
      );
    });

    it('throws when no active device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(service.revokeDevice('user-1')).rejects.toThrow('No active device found');
    });

    it('revokes sessions tied to the device', async () => {
      (prisma.device.findFirst as jest.Mock).mockResolvedValue({
        id: 'd1',
        status: 'ACTIVE',
      });
      (prisma.device.update as jest.Mock).mockResolvedValue({});
      (prisma.userSession.updateMany as jest.Mock).mockResolvedValue({});
      (prisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({});

      await service.revokeDevice('user-1');

      expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deviceId: 'd1' }),
          data: expect.objectContaining({ revokeReason: 'DEVICE_REVOKED' }),
        }),
      );
    });
  });
});
