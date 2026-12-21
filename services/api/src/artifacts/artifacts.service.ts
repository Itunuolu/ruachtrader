import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { Queue } from 'bullmq';
import type { PrismaClient, EaArtifactStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import { JsonLogger } from '@ruach/observability';
import { DI_TOKENS } from '../common/di-tokens.js';
import {
  EA_SCAN_QUEUE_NAME,
  publishOutboxRecord,
  scanOutboxData,
  toOutboxRecord,
} from '../common/outbox.js';
import type { CreateArtifactInput, CreateSettingsInput } from './dto/artifact.dto.js';
import {
  normalizeFilename,
  hasAllowedExtension,
  isPathTraversalSafe,
  allowedEx5Extensions,
  allowedSetExtensions,
  MAX_EX5_SIZE,
  MAX_SET_SIZE,
  getEx5ContentRejectionReason,
  getSetContentRejectionReason,
} from './dto/artifact.dto.js';
import { StorageService } from './storage.service.js';

@Injectable()
export class ArtifactsService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(DI_TOKENS.EA_SCAN_QUEUE) private readonly scanQueue: Queue,
    private readonly storageService: StorageService,
  ) {}

  private readonly logger = new JsonLogger('ruach-api');

  public async createEx5Upload(userId: string, input: CreateArtifactInput, correlationId?: string) {
    const normalizedName = normalizeFilename(input.originalFilename);
    if (!hasAllowedExtension(normalizedName, allowedEx5Extensions)) {
      throw new BadRequestException('Only .ex5 files are accepted');
    }
    if (!isPathTraversalSafe(normalizedName)) {
      throw new BadRequestException('Invalid filename');
    }
    if (!input.declarationAccepted) {
      throw new BadRequestException('You must accept the declaration');
    }

    const storageKey = `users/${userId}/artifacts/${randomUUID()}.ex5`;

    const artifact = await this.prisma.eaArtifact.create({
      data: {
        userId,
        displayName: input.displayName,
        originalFilename: normalizedName,
        storageKey,
        fileSizeBytes: input.fileSizeBytes,
        declarationAccepted: true,
        status: 'PENDING' as EaArtifactStatus,
      },
    });

    const uploadUrl = await this.storageService.createPresignedPutUrl(
      storageKey,
      input.fileSizeBytes,
    );

    await this.auditSink.append({
      action: 'EA_ARTIFACT_UPLOAD_REQUESTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EA_ARTIFACT',
      targetId: artifact.id,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { displayName: input.displayName, fileSizeBytes: input.fileSizeBytes },
    });

    // The object key is an internal storage detail and is not returned: the
    // client uploads through this one URL, and finalization must never take
    // a key from the client.
    return {
      id: artifact.id,
      uploadUrl,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    };
  }

  public async createSettingsUpload(
    userId: string,
    artifactId: string,
    input: CreateSettingsInput,
    correlationId?: string,
  ) {
    const artifact = await this.prisma.eaArtifact.findUnique({ where: { id: artifactId } });
    if (!artifact) {
      throw new NotFoundException('Artifact not found');
    }
    if (artifact.userId !== userId) {
      throw new ForbiddenException();
    }
    if (artifact.status !== ('PENDING' as EaArtifactStatus)) {
      throw new ConflictException('Settings can be changed only while the artifact is pending');
    }

    const normalizedName = normalizeFilename(input.originalFilename);
    if (!hasAllowedExtension(normalizedName, allowedSetExtensions)) {
      throw new BadRequestException('Only .set files are accepted');
    }
    if (!isPathTraversalSafe(normalizedName)) {
      throw new BadRequestException('Invalid filename');
    }

    const storageKey = `users/${userId}/artifacts/${randomUUID()}.set`;

    const settings = await this.prisma.eaSettingsArtifact.upsert({
      where: { eaArtifactId: artifactId },
      create: {
        eaArtifactId: artifactId,
        storageKey,
        fileSizeBytes: input.fileSizeBytes,
      },
      update: {
        storageKey,
        fileSizeBytes: input.fileSizeBytes,
        sha256: null,
      },
    });

    const uploadUrl = await this.storageService.createPresignedPutUrl(
      storageKey,
      input.fileSizeBytes,
    );

    await this.auditSink.append({
      action: 'EA_SETTINGS_UPLOAD_REQUESTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EA_ARTIFACT',
      targetId: artifactId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });

    return {
      id: settings.id,
      uploadUrl,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    };
  }

  public async verifySettings(userId: string, artifactId: string, correlationId?: string) {
    const artifact = await this.prisma.eaArtifact.findUnique({
      where: { id: artifactId },
      include: { settings: true },
    });
    if (!artifact) throw new NotFoundException('Artifact not found');
    if (artifact.userId !== userId) throw new ForbiddenException();
    if (!artifact.settings) throw new NotFoundException('Settings artifact not found');
    if (artifact.status !== ('PENDING' as EaArtifactStatus)) {
      throw new ConflictException('Settings can be verified only while the artifact is pending');
    }

    const objectData = await this.storageService.getObject(artifact.settings.storageKey);
    if (!objectData) {
      throw new UnprocessableEntityException('Settings upload not found');
    }
    const actualSizeBytes = objectData.body.length;
    if (
      objectData.contentLength !== actualSizeBytes ||
      actualSizeBytes !== artifact.settings.fileSizeBytes ||
      actualSizeBytes > MAX_SET_SIZE
    ) {
      throw new BadRequestException('Settings file size does not match the declared size');
    }
    const rejectionReason = getSetContentRejectionReason(objectData.body);
    if (rejectionReason) throw new BadRequestException(rejectionReason);

    const sha256 = createHash('sha256').update(objectData.body).digest('hex');
    await this.prisma.eaSettingsArtifact.update({
      where: { id: artifact.settings.id },
      data: { sha256 },
    });
    await this.auditSink.append({
      action: 'EA_SETTINGS_VERIFIED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EA_SETTINGS_ARTIFACT',
      targetId: artifact.settings.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { sha256, fileSizeBytes: actualSizeBytes },
    });
    return { id: artifact.settings.id, sha256, fileSizeBytes: actualSizeBytes };
  }

  public async verifyEx5(userId: string, artifactId: string, correlationId?: string) {
    const artifact = await this.prisma.eaArtifact.findUnique({
      where: { id: artifactId },
      include: { versions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    if (!artifact) {
      throw new NotFoundException('Artifact not found');
    }
    if (artifact.userId !== userId) {
      throw new ForbiddenException();
    }
    if (artifact.status !== ('PENDING' as EaArtifactStatus)) {
      throw new ConflictException('Artifact is not in PENDING state');
    }

    const objectData = await this.storageService.getObject(artifact.storageKey);
    if (!objectData) {
      throw new UnprocessableEntityException('Upload not found. Please upload the file first.');
    }

    const actualSizeBytes = objectData.body.length;
    if (
      objectData.contentLength !== actualSizeBytes ||
      actualSizeBytes !== artifact.fileSizeBytes
    ) {
      await this.rejectEx5Artifact(
        artifact,
        'SIZE_MISMATCH',
        'Uploaded file size did not match the declared size',
        correlationId,
        { declaredSizeBytes: artifact.fileSizeBytes, actualSizeBytes },
      );
      throw new BadRequestException('Uploaded file size does not match the declared size');
    }

    if (actualSizeBytes > MAX_EX5_SIZE) {
      await this.rejectEx5Artifact(artifact, 'SIZE_EXCEEDED', 'File too large', correlationId, {
        actualSizeBytes,
      });
      throw new BadRequestException('File exceeds maximum size');
    }

    const sha256 = createHash('sha256').update(objectData.body).digest('hex');

    const contentRejectionReason = getEx5ContentRejectionReason(objectData.body);
    if (contentRejectionReason) {
      await this.rejectEx5Artifact(
        artifact,
        'CONTENT_REJECTED',
        contentRejectionReason,
        correlationId,
        { sha256, actualSizeBytes },
      );
      throw new BadRequestException(contentRejectionReason);
    }

    const existingDuplicate = await this.prisma.eaArtifact.findFirst({
      where: {
        userId,
        sha256,
        status: { not: 'DELETED' as EaArtifactStatus },
        id: { not: artifactId },
      },
    });
    if (existingDuplicate) {
      await this.rejectEx5Artifact(
        artifact,
        'DUPLICATE_CONTENT',
        'Duplicate artifact',
        correlationId,
        { sha256 },
      );
      throw new ConflictException('A file with the same content already exists');
    }

    const versionLabel = `v${(artifact.versions.length + 1).toString()}`;
    const versionStorageKey = `users/${userId}/artifacts/${randomUUID()}.ex5`;

    await this.storageService.copyObject(artifact.storageKey, versionStorageKey);

    const { outbox } = await this.prisma.$transaction(async (tx) => {
      await tx.eaArtifact.update({
        where: { id: artifact.id },
        data: {
          status: 'SCANNING' as EaArtifactStatus,
          sha256,
          fileSizeBytes: actualSizeBytes,
        },
      });

      const version = await tx.eaVersion.create({
        data: {
          eaArtifactId: artifact.id,
          versionLabel,
          storageKey: versionStorageKey,
          sha256,
          fileSizeBytes: actualSizeBytes,
        },
      });

      await tx.artifactScan.create({
        data: {
          eaVersionId: version.id,
          scannerName: 'pending',
          result: null,
        },
      });

      const outbox = await tx.outboxMessage.create({
        data: scanOutboxData(version.id, versionStorageKey, sha256),
      });
      return { versionId: version.id, outbox };
    });

    // The scan request is committed together with the SCANNING transition, so
    // a queue outage here only delays the scan: the worker's outbox relay
    // republishes the row. The request itself has already succeeded.
    await publishOutboxRecord(
      this.prisma,
      { [EA_SCAN_QUEUE_NAME]: this.scanQueue },
      toOutboxRecord(outbox),
      this.logger,
    );

    await this.auditSink.append({
      action: 'EA_ARTIFACT_UPLOADED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EA_ARTIFACT',
      targetId: artifact.id,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { sha256, fileSizeBytes: actualSizeBytes },
    });

    return { id: artifact.id, status: 'SCANNING', sha256 };
  }

  public async listArtifacts(userId: string) {
    return this.prisma.eaArtifact.findMany({
      where: { userId, status: { not: 'DELETED' as EaArtifactStatus } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        displayName: true,
        status: true,
        sha256: true,
        fileSizeBytes: true,
        createdAt: true,
        versions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { versionLabel: true, createdAt: true },
        },
      },
    });
  }

  public async getArtifact(userId: string, artifactId: string) {
    const artifact = await this.prisma.eaArtifact.findUnique({
      where: { id: artifactId },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
          include: {
            scans: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
        },
        settings: { select: { id: true, fileSizeBytes: true, createdAt: true, sha256: true } },
      },
    });

    if (!artifact) {
      throw new NotFoundException('Artifact not found');
    }
    if (artifact.userId !== userId) {
      throw new ForbiddenException();
    }

    const downloadUrl =
      artifact.status === ('READY' as EaArtifactStatus)
        ? await this.storageService.createPresignedGetUrl(artifact.storageKey)
        : null;

    return {
      id: artifact.id,
      displayName: artifact.displayName,
      status: artifact.status,
      sha256: artifact.sha256,
      fileSizeBytes: artifact.fileSizeBytes,
      rejectReason: artifact.rejectReason,
      createdAt: artifact.createdAt,
      updatedAt: artifact.updatedAt,
      downloadUrl,
      versions: artifact.versions.map((v) => ({
        id: v.id,
        versionLabel: v.versionLabel,
        sha256: v.sha256,
        fileSizeBytes: v.fileSizeBytes,
        createdAt: v.createdAt,
        scanResult: v.scans[0]?.result ?? null,
      })),
      // `verified` states the fact the deployment rule is built on (a stored
      // `sha256`): a client may offer the settings file to a deployment only
      // when it is true. The stored object key stays out of the response.
      settings: artifact.settings
        ? {
            id: artifact.settings.id,
            fileSizeBytes: artifact.settings.fileSizeBytes,
            createdAt: artifact.settings.createdAt,
            verified: artifact.settings.sha256 !== null,
          }
        : null,
    };
  }

  /**
   * Removes an artifact from use. The stored objects are kept: physical
   * deletion waits for an approved retention policy.
   */
  public async removeArtifact(userId: string, artifactId: string, correlationId?: string) {
    const artifact = await this.prisma.eaArtifact.findUnique({
      where: { id: artifactId },
      select: { userId: true },
    });

    if (!artifact) {
      throw new NotFoundException('Artifact not found');
    }
    if (artifact.userId !== userId) {
      await this.auditArtifactRemoval(
        userId,
        artifactId,
        undefined,
        'REJECTED',
        { reasonCode: 'NOT_OWNER' },
        correlationId,
      );
      throw new ForbiddenException();
    }

    // The condition is part of the update, so a deployment created between
    // the lookup and this statement still stops the removal.
    const removed = await this.prisma.eaArtifact.updateMany({
      where: {
        id: artifactId,
        userId,
        deployments: { none: { status: { notIn: ['TERMINATED'] } } },
      },
      data: { status: 'DELETED' as EaArtifactStatus, deletedAt: new Date() },
    });
    if (removed.count !== 1) {
      await this.auditArtifactRemoval(
        userId,
        artifactId,
        userId,
        'REJECTED',
        { reasonCode: 'ARTIFACT_IN_USE' },
        correlationId,
      );
      throw new ConflictException('Terminate the deployments using this artifact first');
    }

    await this.auditArtifactRemoval(userId, artifactId, userId, 'SUCCEEDED', {}, correlationId);
  }

  private auditArtifactRemoval(
    userId: string,
    artifactId: string,
    ownerUserId: string | undefined,
    outcome: 'SUCCEEDED' | 'REJECTED',
    reason: { reasonCode?: string },
    correlationId?: string,
  ) {
    return this.auditSink.append({
      action: 'EA_ARTIFACT_DELETED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'EA_ARTIFACT',
      targetId: artifactId,
      // Left out for a caller who does not own the artifact.
      ...(ownerUserId !== undefined && { targetOwnerUserId: ownerUserId }),
      outcome,
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: reason,
    });
  }

  private async updateStatus(artifactId: string, status: EaArtifactStatus, rejectReason?: string) {
    await this.prisma.eaArtifact.update({
      where: { id: artifactId },
      data: { status, ...(rejectReason !== undefined && { rejectReason }) },
    });
  }

  /**
   * Move an artifact to a terminal REJECTED state and audit the decision.
   * Rejecting an upload is a security-relevant transition, so it must leave a
   * trail; `reason` is the same operator- and user-facing text persisted on the
   * artifact and carries no artifact content.
   */
  private async rejectEx5Artifact(
    artifact: { id: string; userId: string },
    reasonCode: string,
    reason: string,
    correlationId: string | undefined,
    metadataSafe: Record<string, unknown> = {},
  ): Promise<void> {
    await this.updateStatus(artifact.id, 'REJECTED' as EaArtifactStatus, reason);
    await this.auditSink.append({
      action: 'EA_ARTIFACT_VALIDATION_REJECTED',
      actorType: 'USER',
      actorUserId: artifact.userId,
      targetType: 'EA_ARTIFACT',
      targetId: artifact.id,
      targetOwnerUserId: artifact.userId,
      outcome: 'REJECTED',
      reasonCode,
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: { reason, ...metadataSafe },
    });
  }
}
