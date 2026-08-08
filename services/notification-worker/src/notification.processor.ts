import type {
  PrismaClient,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationPriority,
} from '@ruach/database' with { 'resolution-mode': 'import' };
import type { NotificationType } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';
import type { JsonLogger } from '@ruach/observability';

export interface NotificationJobData {
  userId: string;
  notificationType: NotificationType;
  title?: string;
  body?: string;
  deepLink?: string;
  metadataSafe?: Record<string, unknown>;
  channels?: NotificationChannel[];
  deploymentId?: string;
}

const notificationDefaultsMap: Record<
  string,
  {
    title: string;
    body: string;
    priority: NotificationPriority;
    defaultChannels: NotificationChannel[];
  }
> = {
  ACCOUNT_ADDED: {
    title: 'Trading Account Added',
    body: 'Your trading account has been successfully linked.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_UPLOADED: {
    title: 'EA Uploaded',
    body: 'Your Expert Advisor has been uploaded successfully.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  SCAN_PASSED: {
    title: 'Security Scan Passed',
    body: 'Your EA passed the security scan and is ready for deployment.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  SCAN_FAILED: {
    title: 'Security Scan Failed',
    body: 'Your EA did not pass the security scan.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  DEPLOYMENT_PROVISIONED: {
    title: 'Deployment Provisioned',
    body: 'Your EA deployment has been provisioned.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_STARTED: {
    title: 'EA Started',
    body: 'Your Expert Advisor has started trading.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  EA_STOPPED: {
    title: 'EA Stopped',
    body: 'Your Expert Advisor has been stopped.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  TERMINAL_RESTARTED: {
    title: 'Terminal Restarted',
    body: 'Your trading terminal has been restarted.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  TERMINAL_OFFLINE: {
    title: 'Terminal Offline',
    body: 'Your trading terminal is offline.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  TERMINAL_RECOVERED: {
    title: 'Terminal Recovered',
    body: 'Your trading terminal is back online.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  POSITION_OPENED: {
    title: 'Position Opened',
    body: 'A new trading position has been opened.',
    priority: 'LOW',
    defaultChannels: ['IN_APP'],
  },
  POSITION_CLOSED: {
    title: 'Position Closed',
    body: 'A trading position has been closed.',
    priority: 'LOW',
    defaultChannels: ['IN_APP'],
  },
  RISK_WARNING: {
    title: 'Risk Warning',
    body: 'Your deployment is approaching a risk threshold.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  RISK_LIMIT_BREACHED: {
    title: 'Risk Limit Breached',
    body: 'Your deployment has breached a risk limit.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  AUTOMATED_TRADING_DISABLED: {
    title: 'Automated Trading Disabled',
    body: 'Automated trading has been disabled.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  CLOSE_ALL_REQUESTED: {
    title: 'Close All Requested',
    body: 'All positions are being closed.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  CLOSE_ALL_COMPLETED: {
    title: 'Close All Completed',
    body: 'All positions have been closed.',
    priority: 'NORMAL',
    defaultChannels: ['IN_APP', 'PUSH'],
  },
  DEPLOYMENT_QUARANTINED: {
    title: 'Deployment Quarantined',
    body: 'Your deployment has been quarantined.',
    priority: 'CRITICAL',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
  CREDENTIAL_REPLACEMENT_REQUIRED: {
    title: 'Credential Replacement Required',
    body: 'Your broker credentials need to be updated.',
    priority: 'HIGH',
    defaultChannels: ['IN_APP', 'PUSH', 'EMAIL'],
  },
};

function getDefaults(notificationType: string) {
  const fallback = notificationDefaultsMap['SCAN_PASSED'];
  if (!fallback) throw new Error('Default notification configuration is missing');
  return notificationDefaultsMap[notificationType] ?? fallback;
}

function computeDedupKey(userId: string, type: string, deploymentId?: string): string {
  return `${userId}:${type}:${deploymentId ?? 'global'}`;
}

function isInQuietHours(now: Date, quietStart: string, quietEnd: string): boolean {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const startParts = quietStart.split(':').map(Number) as [number, number];
  const endParts = quietEnd.split(':').map(Number) as [number, number];
  const startMin = startParts[0] * 60 + startParts[1];
  const endMin = endParts[0] * 60 + endParts[1];

  if (startMin <= endMin) {
    return minutes >= startMin && minutes < endMin;
  }
  return minutes >= startMin || minutes < endMin;
}

export async function processNotification(
  job: { data: NotificationJobData; id?: string },
  prisma: PrismaClient,
  auditSink: AuditSink,
  logger: JsonLogger,
): Promise<void> {
  const { userId, notificationType, title, body, deepLink, metadataSafe, channels, deploymentId } =
    job.data;

  const defaults = getDefaults(notificationType);
  const finalTitle = title ?? defaults.title;
  const finalBody = body ?? defaults.body;
  const finalPriority = defaults.priority;
  const targetChannels = channels ?? defaults.defaultChannels;

  const dedupKey = computeDedupKey(userId, notificationType, deploymentId);
  const dedupWindowMs = 300_000;

  const existingDedup = await prisma.notification.findFirst({
    where: {
      dedupKey,
      createdAt: { gte: new Date(Date.now() - dedupWindowMs) },
    },
  });

  if (existingDedup !== null) {
    logger.info('notification_dedup_suppressed', { dedupKey, existingId: existingDedup.id });
    return;
  }

  const notification = await prisma.$transaction(async (tx) => {
    const prefs = await tx.notificationPreference.findUnique({ where: { userId } });

    const inAppEnabled = prefs?.inAppEnabled ?? true;
    const pushEnabled = prefs?.pushEnabled ?? true;
    const emailEnabled = prefs?.emailEnabled ?? true;
    const quietHoursEnabled = prefs?.quietHoursEnabled ?? false;
    const quietHoursStart = prefs?.quietHoursStart ?? null;
    const quietHoursEnd = prefs?.quietHoursEnd ?? null;
    const highSeverityBypass = prefs?.highSeverityBypassQuiet ?? true;

    const channelEnabledMap: Record<NotificationChannel, boolean> = {
      IN_APP: inAppEnabled,
      PUSH: pushEnabled,
      EMAIL: emailEnabled,
    };

    const now = new Date();
    const inQuietHours =
      quietHoursEnabled && quietHoursStart !== null && quietHoursEnd !== null
        ? isInQuietHours(now, quietHoursStart, quietHoursEnd)
        : false;
    const quietHoursBypassed = highSeverityBypass && finalPriority === 'CRITICAL';

    const deliveryInputs = targetChannels.map((channel) => {
      const channelEnabled = channelEnabledMap[channel as NotificationChannel] ?? true;

      if (!channelEnabled) {
        return {
          channel: channel as NotificationChannel,
          status: 'SUPPRESSED' as NotificationDeliveryStatus,
          suppressReason: 'Channel disabled in preferences',
        };
      }

      if (inQuietHours && !quietHoursBypassed && channel !== 'IN_APP') {
        return {
          channel: channel as NotificationChannel,
          status: 'SUPPRESSED' as NotificationDeliveryStatus,
          suppressReason: 'Quiet hours active',
        };
      }

      return {
        channel: channel as NotificationChannel,
        status: 'PENDING' as NotificationDeliveryStatus,
        maxRetries: channel === 'EMAIL' ? 3 : 2,
      };
    });

    const data: Record<string, unknown> = {
      userId,
      notificationType: notificationType as NotificationType,
      priority: finalPriority as NotificationPriority,
      title: finalTitle,
      body: finalBody,
      dedupKey,
      dedupExpiresAt: new Date(Date.now() + dedupWindowMs),
      deepLink: deepLink ?? null,
      deliveries: { create: deliveryInputs },
    };
    if (metadataSafe !== undefined) {
      data['metadataSafe'] = metadataSafe;
    }

    const created = (await tx.notification.create({
      data: data as Parameters<typeof tx.notification.create>[0]['data'],
      include: { deliveries: true },
    })) as {
      id: string;
      deliveries: Array<{
        id: string;
        channel: NotificationChannel;
        status: NotificationDeliveryStatus;
        retryCount: number;
        maxRetries: number;
        lastError: string | null;
        deliveredAt: Date | null;
        readAt: Date | null;
        suppressReason: string | null;
        notificationId: string;
        createdAt: Date;
        updatedAt: Date;
      }>;
      [key: string]: unknown;
    };

    await auditSink.append(
      {
        action: 'NOTIFICATION_CREATED',
        actorType: 'SYSTEM',
        targetType: 'NOTIFICATION',
        targetId: created.id,
        targetOwnerUserId: userId,
        outcome: 'SUCCEEDED',
        metadataSafe: {
          notificationType,
          priority: finalPriority,
          channelCount: targetChannels.length,
          dedupKey,
        },
      },
      tx,
    );

    return created;
  });

  for (const delivery of notification.deliveries) {
    if (delivery.status !== 'PENDING') continue;

    try {
      switch (delivery.channel) {
        case 'IN_APP':
          await prisma.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: 'DELIVERED' as NotificationDeliveryStatus,
              deliveredAt: new Date(),
            },
          });
          break;

        case 'PUSH': {
          const pushDevices = await prisma.device.findMany({
            where: { userId, pushTokenCiphertext: { not: null } },
          });
          for (const device of pushDevices) {
            logger.info('push_delivery_skipped_mock', {
              deviceId: device.id,
              title: finalTitle,
            });
          }
          await prisma.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: 'DELIVERED' as NotificationDeliveryStatus,
              deliveredAt: new Date(),
            },
          });
          break;
        }

        case 'EMAIL': {
          const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { emailDisplay: true },
          });
          logger.info('email_delivery_skipped_mock', {
            to: user?.emailDisplay ?? userId,
            subject: finalTitle,
          });
          await prisma.notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: 'DELIVERED' as NotificationDeliveryStatus,
              deliveredAt: new Date(),
            },
          });
          break;
        }
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown delivery error';
      await prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: 'FAILED' as NotificationDeliveryStatus,
          retryCount: { increment: 1 },
          lastError: errorMessage,
        },
      });
      logger.warn('notification_delivery_failed', {
        deliveryId: delivery.id,
        channel: delivery.channel,
        error: errorMessage,
      });
    }
  }
}
