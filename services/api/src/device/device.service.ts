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

    if (existingPending) {
      const device = await this.prisma.device.update({
        where: { id: existingPending.id },
        data: {
          platform: input.platform,
          status: 'ACTIVE',
          boundAt: new Date(),
          ...(input.publicKey !== undefined && { publicKey: input.publicKey }),
          ...(input.keyAlgorithm !== undefined && { keyAlgorithm: input.keyAlgorithm }),
          ...(input.deviceLabel !== undefined && { deviceLabel: input.deviceLabel }),
          ...(input.appVersion !== undefined && { appVersion: input.appVersion }),
          ...(input.osVersion !== undefined && { osVersion: input.osVersion }),
          ...(input.appInstallationId !== undefined && {
            appInstallationIdHash: hashToken(input.appInstallationId),
          }),
        },
      });

      await this.auditSink.append(
        this.buildAuditFields('DEVICE_BOUND', userId, device.id, correlationId, {
          platform: input.platform,
        }),
      );

      return { id: device.id, status: device.status, deviceLabel: device.deviceLabel };
    }

    const device = await this.prisma.device.create({
      data: {
        userId,
        platform: input.platform,
        status: 'ACTIVE',
        boundAt: new Date(),
        ...(input.publicKey !== undefined && { publicKey: input.publicKey }),
        ...(input.keyAlgorithm !== undefined && { keyAlgorithm: input.keyAlgorithm }),
        ...(input.deviceLabel !== undefined && { deviceLabel: input.deviceLabel }),
        ...(input.appVersion !== undefined && { appVersion: input.appVersion }),
        ...(input.osVersion !== undefined && { osVersion: input.osVersion }),
        ...(input.appInstallationId !== undefined && {
          appInstallationIdHash: hashToken(input.appInstallationId),
        }),
      },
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

  public async revokeDevice(userId: string, correlationId?: string): Promise<void> {
    const device = await this.prisma.device.findFirst({
      where: { userId, status: 'ACTIVE' },
    });

    if (!device) {
      throw new NotFoundException('No active device found');
    }

    await this.prisma.$transaction([
      this.prisma.device.update({
        where: { id: device.id },
        data: { status: 'REVOKED', revokedAt: new Date() },
      }),
      this.prisma.userSession.updateMany({
        where: { userId, deviceId: device.id, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'DEVICE_REVOKED' },
      }),
      this.prisma.refreshToken.updateMany({
        where: {
          session: { userId, deviceId: device.id },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditSink.append(
      this.buildAuditFields('DEVICE_REVOKED', userId, device.id, correlationId),
    );
  }
}
