import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PrismaClient, NotificationType, NotificationChannel } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import { DI_TOKENS } from '../common/di-tokens.js';
import type {
  UpdatePreferencesInput,
  UpdateTypePreferenceInput,
  ListNotificationsQuery,
  MarkReadInput,
} from './dto/notifications.dto.js';

@Injectable()
export class NotificationsService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
  ) {}

  public async getPreferences(userId: string) {
    let prefs = await this.prisma.notificationPreference.findUnique({
      where: { userId },
      include: { typePreferences: true },
    });

    if (prefs === null) {
      prefs = await this.prisma.notificationPreference.create({
        data: { userId },
        include: { typePreferences: true },
      });
    }

    return prefs;
  }

  public async updatePreferences(userId: string, input: UpdatePreferencesInput) {
    const cleanInput: Record<string, boolean | string> = {};
    if (input.inAppEnabled !== undefined) cleanInput['inAppEnabled'] = input.inAppEnabled;
    if (input.pushEnabled !== undefined) cleanInput['pushEnabled'] = input.pushEnabled;
    if (input.emailEnabled !== undefined) cleanInput['emailEnabled'] = input.emailEnabled;
    if (input.quietHoursStart !== undefined) cleanInput['quietHoursStart'] = input.quietHoursStart;
    if (input.quietHoursEnd !== undefined) cleanInput['quietHoursEnd'] = input.quietHoursEnd;
    if (input.quietHoursEnabled !== undefined)
      cleanInput['quietHoursEnabled'] = input.quietHoursEnabled;
    if (input.highSeverityBypassQuiet !== undefined)
      cleanInput['highSeverityBypassQuiet'] = input.highSeverityBypassQuiet;
    if (input.dailyDigestEnabled !== undefined)
      cleanInput['dailyDigestEnabled'] = input.dailyDigestEnabled;

    const prefs = await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...cleanInput } as Parameters<
        typeof this.prisma.notificationPreference.create
      >[0]['data'],
      update: cleanInput as Parameters<typeof this.prisma.notificationPreference.update>[0]['data'],
      include: { typePreferences: true },
    });

    await this.auditSink.append({
      action: 'NOTIFICATION_PREFERENCES_UPDATED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'NOTIFICATION_PREFERENCE',
      targetId: prefs.id,
      outcome: 'SUCCEEDED',
    });

    return prefs;
  }

  public async updateTypePreference(userId: string, input: UpdateTypePreferenceInput) {
    const prefs = await this.prisma.notificationPreference.findUnique({
      where: { userId },
    });
    if (prefs === null) {
      throw new NotFoundException('Notification preferences not found');
    }

    const existing = await this.prisma.notificationTypePreference.findUnique({
      where: {
        preferenceId_notificationType_channel: {
          preferenceId: prefs.id,
          notificationType: input.notificationType as NotificationType,
          channel: input.channel as NotificationChannel,
        },
      },
    });

    if (existing !== null) {
      return this.prisma.notificationTypePreference.update({
        where: { id: existing.id },
        data: { enabled: input.enabled },
      });
    }

    return this.prisma.notificationTypePreference.create({
      data: {
        preferenceId: prefs.id,
        notificationType: input.notificationType as NotificationType,
        channel: input.channel as NotificationChannel,
        enabled: input.enabled,
      },
    });
  }

  public async listNotifications(userId: string, query: ListNotificationsQuery) {
    const where: Record<string, unknown> = { userId };

    if (query.unreadOnly) {
      where['deliveries'] = {
        some: { status: { not: 'READ' as const } },
      };
    }

    if (query.types !== undefined && query.types.length > 0) {
      where['notificationType'] = { in: query.types };
    }

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where: where,
        orderBy: { createdAt: 'desc' },
        take: query.limit,
        skip: query.offset,
        include: { deliveries: true },
      }),
      this.prisma.notification.count({ where: where }),
    ]);

    return { items, total, limit: query.limit, offset: query.offset };
  }

  public async markRead(userId: string, input: MarkReadInput) {
    const now = new Date();
    await this.prisma.notificationDelivery.updateMany({
      where: {
        notificationId: { in: input.ids },
        notification: { userId },
      },
      data: { status: 'READ', readAt: now, deliveredAt: now },
    });
  }

  public async markReadSingle(userId: string, notificationId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (notification === null) {
      throw new NotFoundException('Notification not found');
    }

    await this.prisma.notificationDelivery.updateMany({
      where: { notificationId, status: { not: 'READ' } },
      data: { status: 'READ', readAt: new Date(), deliveredAt: new Date() },
    });
  }

  public async getUnreadCount(userId: string) {
    return this.prisma.notificationDelivery.count({
      where: {
        notification: { userId },
        status: { not: 'READ' },
      },
    });
  }
}
