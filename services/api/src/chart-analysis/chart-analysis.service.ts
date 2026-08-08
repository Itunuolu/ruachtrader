import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type {
  ChartAnalysis,
  ChartAnalysisStatus,
  ChartSignal,
  Prisma,
  PrismaClient,
} from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';
import { DI_TOKENS } from '../common/di-tokens.js';
import { StorageService } from '../artifacts/storage.service.js';
import {
  type CreateChartUploadInput,
  type ChartMimeType,
  normalizeChartFilename,
  validateChartImage,
} from './dto/chart-analysis.dto.js';
import {
  CHART_ANALYSIS_SCHEMA_VERSION,
  ChartProviderError,
  GeminiChartScanner,
  type ChartAnalysisResult,
} from './gemini-chart-scanner.js';

@Injectable()
export class ChartAnalysisService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
    private readonly storageService: StorageService,
    private readonly scanner: GeminiChartScanner,
  ) {}

  public async createUpload(userId: string, input: CreateChartUploadInput, correlationId?: string) {
    const originalFilename = normalizeChartFilename(input.originalFilename);
    const extension = input.mimeType === 'image/png' ? 'png' : 'jpg';
    const storageKey = `users/${userId}/chart-analyses/${randomUUID()}.${extension}`;
    const uploadUrl = await this.storageService.createPresignedPutUrl(
      storageKey,
      input.fileSizeBytes,
    );

    const analysis = await this.prisma.chartAnalysis.create({
      data: {
        userId,
        originalFilename,
        storageKey,
        declaredFileSizeBytes: input.fileSizeBytes,
        mimeType: input.mimeType,
        status: 'PENDING' as ChartAnalysisStatus,
      },
    });

    await this.auditSink.append({
      action: 'CHART_ANALYSIS_UPLOAD_REQUESTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'CHART_ANALYSIS',
      targetId: analysis.id,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: {
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
      },
    });

    return {
      id: analysis.id,
      uploadUrl,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    };
  }

  public async analyze(userId: string, analysisId: string, correlationId?: string) {
    const current = await this.findOwned(userId, analysisId);
    if (current.status === ('COMPLETED' as ChartAnalysisStatus)) {
      return this.toResponse(current);
    }
    if (current.status === ('REJECTED' as ChartAnalysisStatus)) {
      throw new ConflictException('Rejected chart uploads cannot be analyzed');
    }

    const admission = await this.prisma.chartAnalysis.updateMany({
      where: {
        id: analysisId,
        userId,
        status: { in: ['PENDING', 'FAILED'] as ChartAnalysisStatus[] },
      },
      data: {
        status: 'ANALYZING' as ChartAnalysisStatus,
        failureCode: null,
        version: { increment: 1 },
      },
    });
    if (admission.count !== 1) {
      throw new ConflictException('Chart analysis is already in progress');
    }

    await this.auditSink.append({
      action: 'CHART_ANALYSIS_ACCEPTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'CHART_ANALYSIS',
      targetId: analysisId,
      targetOwnerUserId: userId,
      outcome: 'ACCEPTED',
      ...(correlationId !== undefined && { correlationId }),
    });

    const objectData = await this.storageService.getObject(current.storageKey);
    if (objectData === null) {
      await this.rejectUpload(current, 'UPLOAD_NOT_FOUND', userId, correlationId);
      throw new UnprocessableEntityException(
        'Chart upload was not found. Start a new upload and try again.',
      );
    }

    if (
      objectData.contentLength !== objectData.body.length ||
      objectData.body.length !== current.declaredFileSizeBytes
    ) {
      await this.rejectUpload(current, 'FILE_SIZE_MISMATCH', userId, correlationId);
      throw new BadRequestException('Uploaded image size does not match the declared size');
    }

    const validation = validateChartImage(objectData.body, current.mimeType as ChartMimeType);
    if (!validation.valid) {
      await this.rejectUpload(current, validation.reasonCode, userId, correlationId);
      throw new BadRequestException(validation.message);
    }

    const sha256 = createHash('sha256').update(objectData.body).digest('hex');

    let output;
    try {
      output = await this.scanner.scan(objectData.body, validation.image.mimeType);
    } catch (error) {
      const failureCode =
        error instanceof ChartProviderError ? error.failureCode : 'AI_PROVIDER_UNAVAILABLE';
      await this.failAnalysis(analysisId, userId, failureCode, correlationId);
      throw new ServiceUnavailableException(
        'Chart analysis is temporarily unavailable. Please retry.',
      );
    }

    const update = await this.prisma.chartAnalysis.updateMany({
      where: {
        id: analysisId,
        userId,
        status: 'ANALYZING' as ChartAnalysisStatus,
      },
      data: {
        status: 'COMPLETED' as ChartAnalysisStatus,
        schemaVersion: CHART_ANALYSIS_SCHEMA_VERSION,
        model: output.model,
        providerResponseId: output.providerResponseId,
        isForexChart: output.result.isForexChart,
        instrument: output.result.instrument,
        timeframe: output.result.timeframe,
        signal: output.result.signal as ChartSignal,
        confidence: output.result.confidence,
        summary: output.result.summary,
        result: output.result as Prisma.InputJsonValue,
        fileSizeBytes: objectData.body.length,
        sha256,
        analyzedAt: new Date(),
        failureCode: null,
        version: { increment: 1 },
      },
    });
    if (update.count !== 1) {
      throw new ConflictException('Chart analysis state changed before completion');
    }

    await this.auditSink.append({
      action: 'CHART_ANALYSIS_COMPLETED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'CHART_ANALYSIS',
      targetId: analysisId,
      targetOwnerUserId: userId,
      outcome: 'SUCCEEDED',
      ...(correlationId !== undefined && { correlationId }),
      metadataSafe: {
        schemaVersion: CHART_ANALYSIS_SCHEMA_VERSION,
        model: output.model,
        signal: output.result.signal,
        confidence: output.result.confidence,
        width: validation.image.width,
        height: validation.image.height,
      },
    });

    return this.toResponse(await this.findOwned(userId, analysisId));
  }

  public async list(userId: string) {
    const analyses = await this.prisma.chartAnalysis.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return analyses.map((analysis) => this.toResponse(analysis));
  }

  public async get(userId: string, analysisId: string) {
    return this.toResponse(await this.findOwned(userId, analysisId));
  }

  private async findOwned(userId: string, analysisId: string): Promise<ChartAnalysis> {
    const analysis = await this.prisma.chartAnalysis.findFirst({
      where: { id: analysisId, userId },
    });
    if (analysis === null) {
      throw new NotFoundException('Chart analysis not found');
    }
    return analysis;
  }

  private async rejectUpload(
    analysis: ChartAnalysis,
    failureCode: string,
    userId: string,
    correlationId?: string,
  ): Promise<void> {
    await this.prisma.chartAnalysis.updateMany({
      where: {
        id: analysis.id,
        userId,
        status: 'ANALYZING' as ChartAnalysisStatus,
      },
      data: {
        status: 'REJECTED' as ChartAnalysisStatus,
        failureCode,
        version: { increment: 1 },
      },
    });
    await this.auditSink.append({
      action: 'CHART_ANALYSIS_REJECTED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'CHART_ANALYSIS',
      targetId: analysis.id,
      targetOwnerUserId: userId,
      outcome: 'REJECTED',
      reasonCode: failureCode,
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  private async failAnalysis(
    analysisId: string,
    userId: string,
    failureCode: string,
    correlationId?: string,
  ): Promise<void> {
    await this.prisma.chartAnalysis.updateMany({
      where: {
        id: analysisId,
        userId,
        status: 'ANALYZING' as ChartAnalysisStatus,
      },
      data: {
        status: 'FAILED' as ChartAnalysisStatus,
        failureCode,
        version: { increment: 1 },
      },
    });
    await this.auditSink.append({
      action: 'CHART_ANALYSIS_FAILED',
      actorType: 'USER',
      actorUserId: userId,
      targetType: 'CHART_ANALYSIS',
      targetId: analysisId,
      targetOwnerUserId: userId,
      outcome: 'FAILED',
      reasonCode: failureCode,
      ...(correlationId !== undefined && { correlationId }),
    });
  }

  private toResponse(analysis: ChartAnalysis) {
    return {
      id: analysis.id,
      originalFilename: analysis.originalFilename,
      fileSizeBytes: analysis.fileSizeBytes ?? analysis.declaredFileSizeBytes,
      mimeType: analysis.mimeType,
      status: analysis.status,
      schemaVersion: analysis.schemaVersion,
      isForexChart: analysis.isForexChart,
      instrument: analysis.instrument,
      timeframe: analysis.timeframe,
      signal: analysis.signal,
      confidence: analysis.confidence,
      summary: analysis.summary,
      result: analysis.result as ChartAnalysisResult | null,
      failureCode: analysis.failureCode,
      analyzedAt: analysis.analyzedAt?.toISOString() ?? null,
      createdAt: analysis.createdAt.toISOString(),
      updatedAt: analysis.updatedAt.toISOString(),
      version: analysis.version,
    };
  }
}
