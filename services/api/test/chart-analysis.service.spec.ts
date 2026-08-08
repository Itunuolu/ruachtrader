import { NotFoundException } from '@nestjs/common';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit';
import type { StorageService } from '../src/artifacts/storage.service';
import { ChartAnalysisService } from '../src/chart-analysis/chart-analysis.service';
import type { GeminiChartScanner } from '../src/chart-analysis/gemini-chart-scanner';

function png(width: number, height: number): Buffer {
  const body = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(body, 0);
  body.writeUInt32BE(13, 8);
  body.write('IHDR', 12, 'ascii');
  body.writeUInt32BE(width, 16);
  body.writeUInt32BE(height, 20);
  return body;
}

function record(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-07-30T20:00:00.000Z');
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    originalFilename: 'eurusd.png',
    storageKey: 'users/22222222-2222-4222-8222-222222222222/chart-analyses/private.png',
    declaredFileSizeBytes: 33,
    fileSizeBytes: null,
    mimeType: 'image/png',
    sha256: null,
    status: 'PENDING',
    schemaVersion: null,
    model: null,
    providerResponseId: null,
    isForexChart: null,
    instrument: null,
    timeframe: null,
    signal: null,
    confidence: null,
    summary: null,
    result: null,
    failureCode: null,
    analyzedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    ...overrides,
  };
}

describe('ChartAnalysisService', () => {
  it('uses an owner-bound lookup so a cross-user identifier is indistinguishable from absent', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = new ChartAnalysisService(
      { chartAnalysis: { findFirst } } as unknown as PrismaClient,
      { append: jest.fn() } as unknown as AuditSink,
      {} as StorageService,
      {} as GeminiChartScanner,
    );

    await expect(
      service.get('attacker-user', '11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: '11111111-1111-4111-8111-111111111111',
        userId: 'attacker-user',
      },
    });
  });

  it('admits one lifecycle transition and persists only structured analysis', async () => {
    const pending = record();
    const result = {
      isForexChart: true,
      instrument: 'EUR/USD',
      timeframe: 'H1',
      signal: 'BUY' as const,
      confidence: 67,
      summary: 'Visible momentum favors the upper side of the range.',
      patterns: [
        {
          name: 'Ascending support',
          direction: 'BULLISH' as const,
          evidence: 'Successive visible lows are higher.',
        },
      ],
      supportLevels: ['1.0800'],
      resistanceLevels: ['1.0860'],
      invalidation: 'Visible structure fails below 1.0800.',
      riskNotes: ['This is a screenshot-only demo observation.'],
      limitations: ['No live spread or subsequent candles are available.'],
    };
    const completed = record({
      status: 'COMPLETED',
      fileSizeBytes: 33,
      schemaVersion: 'RT-CHART-ANALYSIS-1',
      model: 'gemini-2.5-flash',
      providerResponseId: 'resp_safe',
      isForexChart: true,
      instrument: 'EUR/USD',
      timeframe: 'H1',
      signal: 'BUY',
      confidence: 67,
      summary: result.summary,
      result,
      analyzedAt: new Date('2026-07-30T20:00:01.000Z'),
      version: 3,
    });
    const findFirst = jest.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(completed);
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const audit = { append: jest.fn().mockResolvedValue('audit-id') };
    const image = png(800, 600);
    const storage = {
      getObject: jest.fn().mockResolvedValue({ body: image, contentLength: image.length }),
    };
    const scanner = {
      scan: jest.fn().mockResolvedValue({
        model: 'gemini-2.5-flash',
        providerResponseId: 'resp_safe',
        result,
      }),
    };
    const service = new ChartAnalysisService(
      { chartAnalysis: { findFirst, updateMany } } as unknown as PrismaClient,
      audit as unknown as AuditSink,
      storage as unknown as StorageService,
      scanner as unknown as GeminiChartScanner,
    );

    const response = await service.analyze(
      pending.userId,
      pending.id,
      '33333333-3333-4333-8333-333333333333',
    );

    expect(response).toMatchObject({ status: 'COMPLETED', signal: 'BUY', confidence: 67 });
    expect(updateMany).toHaveBeenCalledTimes(2);
    expect(scanner.scan).toHaveBeenCalledWith(image, 'image/png');
    expect(audit.append.mock.calls.map(([event]) => event.action)).toEqual([
      'CHART_ANALYSIS_ACCEPTED',
      'CHART_ANALYSIS_COMPLETED',
    ]);
  });
});
