import { Inject, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink, AuditEventDraft } from '@ruach/audit';
import { hashToken } from '@ruach/auth';
import { DI_TOKENS } from '../common/di-tokens.js';
import type { RegisterDeviceInput } from './dto/register-device.dto.js';
import type { RenameDeviceInput } from './dto/rename-device.dto.js';

@Injectable()
export class DeviceService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
  ) {}

  private buildAuditFields(
    action: string,
    userId: string,
    targetId: string,
    correlationId?: string,
    metadataSafe?: Record<string, unknown>,
  ): AuditEventDraft {
    return {
      action,
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'DEVICE',
      targetId,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      ...(metadataSafe !== undefined && { metadataSafe }),
    };
  }

  public async registerDevice(
    userId: string,
    input: RegisterDeviceInput,
    sessionId: string,
    correlationId?: string,
  ): Promise<{ id: string; status: string; deviceLabel: string | null }> {
    const existingActive = await this.prisma.device.findFirst({
      where: { userId, status: 'ACTIVE' },
    });

    if (existingActive) {
      throw new ConflictException('User already has an active device');
    }

    const existingPending = await this.prisma.device.findFirst({
      where: { userId, status: 'PENDING' },
    });

    const bound = {
      status: 'ACTIVE' as const,
      boundAt: new Date(),
      ...(input.publicKey !== undefined && { publicKey: input.publicKey }),
      ...(input.keyAlgorithm !== undefined && { keyAlgorithm: input.keyAlgorithm }),
      ...(input.deviceLabel !== undefined && { deviceLabel: input.deviceLabel }),
      ...(input.appVersion !== undefined && { appVersion: input.appVersion }),
      ...(input.osVersion !== undefined && { osVersion: input.osVersion }),
      ...(input.appInstallationId !== undefined && {
        appInstallationIdHash: hashToken(input.appInstallationId),
      }),
    };

    // The device and the session that bound it are saved together. A first
    // login cannot name a device that does not exist yet, so the session is
    // bound here; from then on revoking the device ends it.
    const device = await this.prisma.$transaction(async (tx) => {
      const saved = existingPending
        ? await tx.device.update({
            where: { id: existingPending.id },
            data: { platform: input.platform, ...bound },
          })
        : await tx.device.create({
            data: { userId, platform: input.platform, ...bound },
          });
      await tx.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { deviceId: saved.id },
      });
      return saved;
    });

    await this.auditSink.append(
      this.buildAuditFields('DEVICE_BOUND', userId, device.id, correlationId, {
        platform: input.platform,
      }),
    );

    return { id: device.id, status: device.status, deviceLabel: device.deviceLabel };
  }

  public async getCurrentDevice(userId: string): Promise<{
    id: string;
    platform: string;
    deviceLabel: string | null;
    appVersion: string | null;
    osVersion: string | null;
    status: string;
    boundAt: Date | null;
    lastSeenAt: Date | null;
  } | null> {
    const device = await this.prisma.device.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: {
        id: true,
        platform: true,
        deviceLabel: true,
        appVersion: true,
        osVersion: true,
        status: true,
        boundAt: true,
        lastSeenAt: true,
      },
    });

    return device;
  }

  public async renameDevice(
    userId: string,
    input: RenameDeviceInput,
    correlationId?: string,
  ): Promise<{ id: string; deviceLabel: string }> {
    const device = await this.prisma.device.findFirst({
      where: { userId, status: 'ACTIVE' },
    });

    if (!device) {
      throw new NotFoundException('No active device found');
    }

    const updated = await this.prisma.device.update({
      where: { id: device.id },
      data: { deviceLabel: input.deviceLabel },
    });

    await this.auditSink.append(
      this.buildAuditFields('DEVICE_RENAMED', userId, device.id, correlationId),
    );

    return { id: updated.id, deviceLabel: updated.deviceLabel ?? '' };
  }

  public async revokeDevice(
    userId: string,
    sessionId: string,
    correlationId?: string,
  ): Promise<void> {
    const device = await this.prisma.device.findFirst({
      where: { userId, status: 'ACTIVE' },
    });

    if (!device) {
      throw new NotFoundException('No active device found');
    }

    // The sessions a revocation ends: every one bound to the device, and the
    // one asking for it, which is the device's own even when it was opened
    // before the device was registered.
    const sessions = { userId, OR: [{ deviceId: device.id }, { id: sessionId }] };
    const revokedAt = new Date();

    await this.prisma.$transaction([
      this.prisma.device.update({
        where: { id: device.id },
        data: { status: 'REVOKED', revokedAt },
      }),
      this.prisma.userSession.updateMany({
        where: { ...sessions, revokedAt: null },
        data: { revokedAt, revokeReason: 'DEVICE_REVOKED' },
      }),
      this.prisma.refreshToken.updateMany({
        where: { session: sessions, revokedAt: null },
        data: { revokedAt },
      }),
    ]);

    await this.auditSink.append(
      this.buildAuditFields('DEVICE_REVOKED', userId, device.id, correlationId),
    );
  }
}
