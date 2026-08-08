import { NotificationsService } from '../src/notifications/notifications.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';

function createMockPrisma(): PrismaClient {
  return {
    notificationPreference: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      create: jest.fn(),
    },
    notificationTypePreference: {
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    notification: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    notificationDelivery: {
      updateMany: jest.fn(),
      count: jest.fn(),
    },
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return { append: jest.fn().mockResolvedValue('audit-id') };
}

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    service = new NotificationsService(prisma, audit);
    jest.clearAllMocks();
  });

  describe('getPreferences', () => {
    it('returns existing preferences', async () => {
      const mockPrefs = {
        id: 'p1',
        userId: 'u1',
        inAppEnabled: true,
        pushEnabled: false,
        emailEnabled: true,
        quietHoursStart: null,
        quietHoursEnd: null,
        quietHoursEnabled: false,
        highSeverityBypassQuiet: true,
        dailyDigestEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
        typePreferences: [],
      };
      (prisma.notificationPreference.findUnique as jest.Mock).mockResolvedValue(mockPrefs);

      const result = await service.getPreferences('u1');
      expect(result).toEqual(mockPrefs);
      expect(prisma.notificationPreference.create).not.toHaveBeenCalled();
    });

    it('creates default preferences when none exist', async () => {
      (prisma.notificationPreference.findUnique as jest.Mock).mockResolvedValue(null);
      const created = {
        id: 'p1',
        userId: 'u1',
        inAppEnabled: true,
        pushEnabled: true,
        emailEnabled: true,
        quietHoursStart: null,
        quietHoursEnd: null,
        quietHoursEnabled: false,
        highSeverityBypassQuiet: true,
        dailyDigestEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
        typePreferences: [],
      };
      (prisma.notificationPreference.create as jest.Mock).mockResolvedValue(created);

      const result = await service.getPreferences('u1');
      expect(result).toEqual(created);
      expect(prisma.notificationPreference.create).toHaveBeenCalledWith({
        data: { userId: 'u1' },
        include: { typePreferences: true },
      });
    });
  });

  describe('updatePreferences', () => {
    it('upserts preferences and creates audit event', async () => {
      const updated = {
        id: 'p1',
        userId: 'u1',
        inAppEnabled: false,
        pushEnabled: true,
        emailEnabled: false,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
        quietHoursEnabled: true,
        highSeverityBypassQuiet: true,
        dailyDigestEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 2,
        typePreferences: [],
      };
      (prisma.notificationPreference.upsert as jest.Mock).mockResolvedValue(updated);

      const result = await service.updatePreferences('u1', {
        pushEnabled: true,
        quietHoursEnabled: true,
        quietHoursStart: '22:00',
        quietHoursEnd: '07:00',
      });

      expect(result).toEqual(updated);
      expect(prisma.notificationPreference.upsert).toHaveBeenCalled();
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'NOTIFICATION_PREFERENCES_UPDATED' }),
      );
    });
  });

  describe('listNotifications', () => {
    it('returns paginated notifications', async () => {
      const mockItems = [
        {
          id: 'n1',
          userId: 'u1',
          notificationType: 'EA_UPLOADED',
          priority: 'NORMAL',
          title: 'Test',
          body: 'Body',
          dedupKey: null,
          dedupExpiresAt: null,
          deepLink: null,
          metadataSafe: null,
          createdAt: new Date(),
          deliveries: [],
        },
      ];
      (prisma.notification.findMany as jest.Mock).mockResolvedValue(mockItems);
      (prisma.notification.count as jest.Mock).mockResolvedValue(1);

      const result = await service.listNotifications('u1', { limit: 50, offset: 0 });
      expect(result.items).toEqual(mockItems);
      expect(result.total).toBe(1);
    });

    it('filters unread only', async () => {
      (prisma.notification.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.notification.count as jest.Mock).mockResolvedValue(0);

      await service.listNotifications('u1', { limit: 50, offset: 0, unreadOnly: true });
      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
      );
    });
  });

  describe('markRead', () => {
    it('updates delivery status', async () => {
      (prisma.notificationDelivery.updateMany as jest.Mock).mockResolvedValue({ count: 2 });

      await service.markRead('u1', { ids: ['n1', 'n2'] });
      expect(prisma.notificationDelivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { notificationId: { in: ['n1', 'n2'] }, notification: { userId: 'u1' } },
          data: expect.objectContaining({ status: 'READ' }),
        }),
      );
    });
  });

  describe('getUnreadCount', () => {
    it('returns count of non-read deliveries', async () => {
      (prisma.notificationDelivery.count as jest.Mock).mockResolvedValue(3);

      const result = await service.getUnreadCount('u1');
      expect(result).toBe(3);
    });
  });
});
