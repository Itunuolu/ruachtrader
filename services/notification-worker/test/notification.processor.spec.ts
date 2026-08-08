import { processNotification, type NotificationJobData } from '../src/notification.processor';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockLogger(): any {
  return { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
}

function deliveryCreateInputs(data: Record<string, unknown>): Array<Record<string, unknown>> {
  const nested = data['deliveries'] as
    { readonly create?: Array<Record<string, unknown>> } | undefined;
  return nested?.create ?? [];
}

function createMockPrisma(): PrismaClient {
  let notificationIdCounter = 1;
  let deliveryIdCounter = 1;

  return {
    notification: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest
        .fn()
        .mockImplementation(
          (args: { data: Record<string, unknown>; include?: Record<string, boolean> }) => {
            const id = `n${notificationIdCounter++}`;
            const deliveries = deliveryCreateInputs(args.data);
            return {
              id,
              ...args.data,
              deliveries: deliveries.map((d) => ({
                id: `nd${deliveryIdCounter++}`,
                ...d,
                notificationId: id,
              })),
            };
          },
        ),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    notificationDelivery: {
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
    },
    notificationPreference: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'p1',
        userId: 'u1',
        inAppEnabled: true,
        pushEnabled: true,
        emailEnabled: true,
        quietHoursEnabled: false,
        quietHoursStart: null,
        quietHoursEnd: null,
        highSeverityBypassQuiet: true,
        dailyDigestEnabled: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
      }),
    },
    notificationTypePreference: {
      findUnique: jest.fn(),
    },
    user: {
      findUnique: jest.fn().mockResolvedValue({ id: 'u1', emailDisplay: 'test@example.com' }),
    },
    device: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn(async (fn: (tx: Record<string, unknown>) => unknown) => {
      const tx = {
        notification: {
          create: jest
            .fn()
            .mockImplementation(
              (args: { data: Record<string, unknown>; include?: Record<string, boolean> }) => {
                const id = `n${notificationIdCounter++}`;
                const deliveries = deliveryCreateInputs(args.data);
                return {
                  id,
                  ...args.data,
                  deliveries: deliveries.map((d) => ({
                    id: `nd${deliveryIdCounter++}`,
                    ...d,
                    notificationId: id,
                  })),
                };
              },
            ),
        },
        notificationPreference: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'p1',
            userId: 'u1',
            inAppEnabled: true,
            pushEnabled: true,
            emailEnabled: true,
            quietHoursEnabled: false,
            quietHoursStart: null,
            quietHoursEnd: null,
            highSeverityBypassQuiet: true,
            dailyDigestEnabled: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            version: 1,
          }),
        },
      };
      return await fn(tx);
    }),
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return { append: jest.fn().mockResolvedValue('audit-id') };
}

describe('processNotification', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;
  let logger: ReturnType<typeof createMockLogger>;

  const baseJob: NotificationJobData = {
    userId: 'u1',
    notificationType: 'EA_UPLOADED',
  };

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    logger = createMockLogger();
    jest.clearAllMocks();
  });

  it('skips duplicate notifications within dedup window', async () => {
    const existingNotification = { id: 'n-existing', dedupKey: 'u1:EA_UPLOADED:global' };
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(existingNotification);

    await processNotification({ data: baseJob }, prisma, audit, logger);

    expect(logger.info).toHaveBeenCalledWith('notification_dedup_suppressed', expect.any(Object));
    expect(audit.append).not.toHaveBeenCalled();
  });

  it('creates notification with default channels and delivers in-app', async () => {
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(null);

    await processNotification({ data: baseJob }, prisma, audit, logger);

    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'NOTIFICATION_CREATED' }),
      expect.anything(),
    );
  });

  it('suppresses push/email channels during quiet hours', async () => {
    const txPrefs = {
      id: 'p1',
      userId: 'u1',
      inAppEnabled: true,
      pushEnabled: true,
      emailEnabled: true,
      quietHoursEnabled: true,
      quietHoursStart: '00:00',
      quietHoursEnd: '23:59',
      highSeverityBypassQuiet: false,
      dailyDigestEnabled: false,
    };

    const txCreate = jest
      .fn()
      .mockImplementation(
        (args: { data: Record<string, unknown>; include?: Record<string, boolean> }) => {
          const deliveries = deliveryCreateInputs(args.data);
          return {
            id: 'n-quiet',
            ...args.data,
            deliveries: deliveries.map((d) => ({
              id: `nd-${d['channel']}`,
              ...d,
              notificationId: 'n-quiet',
            })),
          };
        },
      );

    const tx = {
      notification: { create: txCreate },
      notificationPreference: { findUnique: jest.fn().mockResolvedValue(txPrefs) },
    };

    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (t: unknown) => unknown) => {
      return await fn(tx);
    });
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(null);

    await processNotification(
      { data: { ...baseJob, channels: ['IN_APP', 'PUSH', 'EMAIL'] } },
      prisma,
      audit,
      logger,
    );

    const createCall = txCreate.mock.calls[0];
    const deliveriesArg = deliveryCreateInputs(createCall[0].data);
    const suppressedPush = deliveriesArg.find((d) => d['channel'] === 'PUSH');
    const suppressedEmail = deliveriesArg.find((d) => d['channel'] === 'EMAIL');
    expect(suppressedPush?.['status']).toBe('SUPPRESSED');
    expect(suppressedEmail?.['status']).toBe('SUPPRESSED');
  });

  it('allows critical notifications to bypass quiet hours', async () => {
    const txPrefs = {
      id: 'p1',
      userId: 'u1',
      inAppEnabled: true,
      pushEnabled: true,
      emailEnabled: true,
      quietHoursEnabled: true,
      quietHoursStart: '00:00',
      quietHoursEnd: '23:59',
      highSeverityBypassQuiet: true,
      dailyDigestEnabled: false,
    };

    const txCreate = jest
      .fn()
      .mockImplementation(
        (args: { data: Record<string, unknown>; include?: Record<string, boolean> }) => {
          const deliveries = deliveryCreateInputs(args.data);
          return {
            id: 'n-critical',
            ...args.data,
            deliveries: deliveries.map((d) => ({
              id: `nd-${d['channel']}`,
              ...d,
              notificationId: 'n-critical',
            })),
          };
        },
      );

    const tx = {
      notification: { create: txCreate },
      notificationPreference: { findUnique: jest.fn().mockResolvedValue(txPrefs) },
    };

    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (t: unknown) => unknown) => {
      return await fn(tx);
    });
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(null);

    await processNotification(
      {
        data: {
          ...baseJob,
          notificationType: 'RISK_LIMIT_BREACHED',
        },
      },
      prisma,
      audit,
      logger,
    );

    const createCall = txCreate.mock.calls[0];
    const deliveriesArg = deliveryCreateInputs(createCall[0].data);
    const pushDelivery = deliveriesArg.find((d) => d['channel'] === 'PUSH');
    expect(pushDelivery?.['status']).toBe('PENDING');
  });

  it('suppresses disabled channels', async () => {
    const txPrefs = {
      id: 'p1',
      userId: 'u1',
      inAppEnabled: true,
      pushEnabled: false,
      emailEnabled: false,
      quietHoursEnabled: false,
      quietHoursStart: null,
      quietHoursEnd: null,
      highSeverityBypassQuiet: true,
      dailyDigestEnabled: false,
    };

    const txCreate = jest
      .fn()
      .mockImplementation(
        (args: { data: Record<string, unknown>; include?: Record<string, boolean> }) => {
          const deliveries = deliveryCreateInputs(args.data);
          return {
            id: 'n-disabled',
            ...args.data,
            deliveries: deliveries.map((d) => ({
              id: `nd-${d['channel']}`,
              ...d,
              notificationId: 'n-disabled',
            })),
          };
        },
      );

    const tx = {
      notification: { create: txCreate },
      notificationPreference: { findUnique: jest.fn().mockResolvedValue(txPrefs) },
    };

    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (t: unknown) => unknown) => {
      return await fn(tx);
    });
    (prisma.notification.findFirst as jest.Mock).mockResolvedValue(null);

    await processNotification(
      { data: { ...baseJob, channels: ['IN_APP', 'PUSH', 'EMAIL'] } },
      prisma,
      audit,
      logger,
    );

    const createCall = txCreate.mock.calls[0];
    const deliveriesArg = deliveryCreateInputs(createCall[0].data);
    const suppressedPush = deliveriesArg.find((d) => d['channel'] === 'PUSH');
    const suppressedEmail = deliveriesArg.find((d) => d['channel'] === 'EMAIL');
    expect(suppressedPush?.['status']).toBe('SUPPRESSED');
    expect(suppressedEmail?.['status']).toBe('SUPPRESSED');
  });
});
