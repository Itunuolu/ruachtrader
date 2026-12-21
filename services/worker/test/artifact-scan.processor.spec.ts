import { existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import type { AuditSink } from '@ruach/audit';
import { Prisma } from '@ruach/database';
import type { PrismaClient } from '@ruach/database';
import type { MalwareScanEvidence } from '@ruach/malware-scanner';
import type { JsonLogger } from '@ruach/observability';
import {
  artifactDigestMatches,
  buildIntegrityMismatchRow,
  buildScanRowUpdate,
  isFinalScanAttempt,
  runArtifactScan,
  scanEffect,
  type ArtifactScanDependencies,
  type ArtifactScanRowUpdate,
} from '../src/artifact-scan.processor.js';

describe('artifact scan integrity', () => {
  it('accepts the exact queued SHA-256 digest', () => {
    const body = Buffer.from('opaque ex5 test bytes');
    const digest = createHash('sha256').update(body).digest('hex');

    expect(artifactDigestMatches(body, digest)).toBe(true);
  });

  it('rejects content changed after verification', () => {
    const originalDigest = createHash('sha256').update('original').digest('hex');

    expect(artifactDigestMatches(Buffer.from('changed'), originalDigest)).toBe(false);
  });
});

describe('artifact scan row payloads', () => {
  const scannedAt = new Date('2026-01-01T00:00:00.000Z');
  // Generated from schema.prisma, so it cannot drift from the real table.
  const columns = new Set(Object.keys(Prisma.ArtifactScanScalarFieldEnum));
  const scannedSha256 = 'a'.repeat(64);

  const clean = { engineVersion: 'clamav-local', result: 'clean', scannedSha256 } as const;
  const malicious = {
    engineVersion: 'clamav-local',
    result: 'malicious',
    scannedSha256,
    virusName: 'Ruach.Test.ScannerProof.UNOFFICIAL',
  } as const;
  const scanError = { engineVersion: 'clamav-local', result: 'error', scannedSha256 } as const;

  const rows: readonly (readonly [string, ArtifactScanRowUpdate])[] = [
    ['a clean verdict', buildScanRowUpdate(clean, scannedAt)],
    ['a detection', buildScanRowUpdate(malicious, scannedAt)],
    ['a scanner error', buildScanRowUpdate(scanError, scannedAt)],
    ['an integrity mismatch', buildIntegrityMismatchRow(scannedAt)],
  ];

  // Prisma types `updateMany` as `<T extends Args>(args: SelectSubset<T, Args>)`,
  // so `data` is inferred generically and its contents are never excess-property
  // checked: a field that is not a column typechecks and fails only when the
  // query runs. A detection wrote `virusName`, which this table has no column
  // for, so every malicious verdict aborted its transaction and left the
  // artifact short of a terminal state. Neither tsc nor the always-clean mock
  // scanner could see it, which leaves this assertion as the only guard.
  it.each(rows)('writes only real columns for %s', (_description, row) => {
    expect(Object.keys(row).filter((column) => !columns.has(column))).toStrictEqual([]);
  });

  it('records the signature name as evidence on a detection', () => {
    const row = buildScanRowUpdate(malicious, scannedAt);

    expect(row.result).toBe('MALICIOUS');
    expect(row.evidence).toStrictEqual({ virusName: 'Ruach.Test.ScannerProof.UNOFFICIAL' });
  });

  // clamd answers a z-prefixed command with a NUL-terminated reply, and a name
  // carrying that terminator cannot be stored or audited.
  it('keeps a detection name free of control bytes', () => {
    const row = buildScanRowUpdate(malicious, scannedAt);

    expect(row.evidence?.['virusName']).not.toMatch(/\p{Cc}/u);
  });

  it('names an unidentified detection rather than dropping it', () => {
    const row = buildScanRowUpdate(
      { engineVersion: 'clamav-local', result: 'malicious', scannedSha256 },
      scannedAt,
    );

    // A detection with no evidence at all reads like a clean scan in the record.
    expect(row.evidence).toStrictEqual({ virusName: 'unknown' });
  });

  it('does not record a signature name when no detection was made', () => {
    expect(buildScanRowUpdate(clean, scannedAt).evidence).toBeUndefined();
    expect(buildScanRowUpdate(scanError, scannedAt).evidence).not.toHaveProperty('virusName');
  });
});

describe('artifact scan verdicts', () => {
  const scannedAt = new Date('2026-01-01T00:00:00.000Z');
  const scannedSha256 = 'a'.repeat(64);
  const clean: MalwareScanEvidence = {
    engineVersion: 'clamav-local',
    result: 'clean',
    scannedSha256,
  };
  const malicious: MalwareScanEvidence = {
    engineVersion: 'clamav-local',
    result: 'malicious',
    scannedSha256,
    virusName: 'EICAR-Test-File',
  };
  const scanError: MalwareScanEvidence = {
    engineVersion: 'clamav-local',
    result: 'error',
    scannedSha256,
  };

  it.each([
    ['INTEGRITY_MISMATCH', 'Artifact integrity check failed', 'EA_ARTIFACT_INTEGRITY_REJECTED'],
    ['MALICIOUS', 'Malicious content detected', 'EA_ARTIFACT_SCAN_MALICIOUS'],
    ['SCANNER_ERROR', 'Security scan could not be completed', 'EA_ARTIFACT_SCAN_ERROR'],
    ['SCAN_NOT_RUN', 'Security scan could not be completed', 'EA_ARTIFACT_SCAN_ERROR'],
  ] as const)('rejects the artifact for a %s verdict', (kind, reason, action) => {
    const effect = scanEffect(
      kind === 'INTEGRITY_MISMATCH'
        ? { kind, expectedSha256: scannedSha256, computedSha256: 'b'.repeat(64) }
        : kind === 'MALICIOUS'
          ? { kind, evidence: malicious }
          : kind === 'SCANNER_ERROR'
            ? { kind, evidence: scanError }
            : { kind, errorName: 'NoSuchKey' },
      scannedAt,
    );

    expect(effect.rejection).toEqual({ reason });
    expect(effect.scanRow.result).not.toBe('CLEAN');
    expect(effect.audit).toMatchObject({ action, outcome: 'FAILED' });
    expect(effect.log.level).toBe('warn');
  });

  it('makes the artifact usable only for a clean verdict', () => {
    const effect = scanEffect({ kind: 'CLEAN', evidence: clean }, scannedAt);

    expect(effect.rejection).toBeUndefined();
    expect(effect.scanRow.result).toBe('CLEAN');
    expect(effect.audit).toMatchObject({ action: 'EA_ARTIFACT_SCAN_CLEAN', outcome: 'SUCCEEDED' });
  });

  it('records why a scan could not run without recording the raw error', () => {
    const effect = scanEffect({ kind: 'SCAN_NOT_RUN', errorName: 'NoSuchKey' }, scannedAt);

    expect(effect.scanRow).toMatchObject({
      result: 'ERROR',
      scannerName: 'not-run',
      evidence: { reason: 'Artifact could not be read for scanning (NoSuchKey)' },
    });
    expect(effect.audit.metadataSafe).toEqual({ engine: 'not-run', error: 'NoSuchKey' });
  });

  it.each([
    [{}, true],
    [{ attempts: 3, attemptsMade: 0 }, false],
    [{ attempts: 3, attemptsMade: 1 }, false],
    [{ attempts: 3, attemptsMade: 2 }, true],
    [{ attemptsMade: 0 }, true],
  ] as const)('tells the last attempt apart: %j', (job, expected) => {
    expect(isFinalScanAttempt(job)).toBe(expected);
  });
});

describe('artifact scan execution', () => {
  const ARTIFACT_ID = '22222222-2222-4222-8222-222222222222';
  const VERSION_ID = '33333333-3333-4333-8333-333333333333';
  const BODY = Buffer.from('MZ synthetic artifact bytes that no scanner will flag');
  const SHA = createHash('sha256').update(BODY).digest('hex');
  const RAW_ERROR_MARKER = 'RAW-STORAGE-ERROR-MARKER';
  const SCANNING_ARTIFACT = { where: { id: ARTIFACT_ID, status: 'SCANNING' } };

  function harness() {
    const operation = () => jest.fn<(input: unknown) => Promise<unknown>>();
    const tx = {
      eaVersion: { findUnique: operation().mockResolvedValue({ eaArtifactId: ARTIFACT_ID }) },
      artifactScan: { updateMany: operation().mockResolvedValue({ count: 1 }) },
      eaArtifact: { updateMany: operation().mockResolvedValue({ count: 1 }) },
    };
    const transaction = jest.fn<(run: (client: unknown) => Promise<unknown>) => Promise<unknown>>();
    transaction.mockImplementation(async (run) => run(tx));
    const prisma = { ...tx, $transaction: transaction };
    const audit = {
      append: jest.fn<(input: unknown) => Promise<string>>().mockResolvedValue('audit-id'),
    };
    const store = {
      get: jest.fn<(key: string) => Promise<Buffer | null>>().mockResolvedValue(BODY),
    };
    const scanner = { scan: jest.fn<(request: unknown) => Promise<MalwareScanEvidence>>() };
    const logger = {
      info: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
      warn: jest.fn<(body: string, attributes?: Record<string, unknown>) => void>(),
    };
    const tmpFile = join(tmpdir(), `ruach-scan-spec-${randomBytes(6).toString('hex')}`);
    const deps = {
      prisma: prisma as unknown as PrismaClient,
      auditSink: audit as unknown as AuditSink,
      objectStore: store,
      createScanner: async () => scanner,
      logger: logger as unknown as JsonLogger,
      tmpFile,
    } satisfies ArtifactScanDependencies;
    const run = (attempt?: readonly [attempts: number, attemptsMade: number]) =>
      runArtifactScan(
        {
          data: {
            eaVersionId: VERSION_ID,
            storageKey: 'users/u/artifacts/a.ex5',
            sha256: SHA,
          },
          ...(attempt === undefined ? {} : { attempts: attempt[0], attemptsMade: attempt[1] }),
        },
        deps,
      );
    return { tx, audit, store, scanner, logger, tmpFile, run };
  }

  it('moves a clean artifact to READY under the still-scanning guard and removes the copy', async () => {
    const h = harness();
    h.scanner.scan.mockResolvedValue({
      engineVersion: 'clamav-local',
      result: 'clean',
      scannedSha256: SHA,
    });

    await h.run();

    expect(h.tx.artifactScan.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ result: 'CLEAN' }) }),
    );
    expect(h.tx.eaArtifact.updateMany).toHaveBeenCalledWith({
      ...SCANNING_ARTIFACT,
      data: { status: 'READY' },
    });
    expect(h.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EA_ARTIFACT_SCAN_CLEAN', outcome: 'SUCCEEDED' }),
    );
    expect(existsSync(h.tmpFile)).toBe(false);
  });

  it('rejects a malicious artifact only while it is still scanning', async () => {
    const h = harness();
    h.scanner.scan.mockResolvedValue({
      engineVersion: 'clamav-local',
      result: 'malicious',
      scannedSha256: SHA,
      virusName: 'EICAR-Test-File',
    });

    await h.run();

    expect(h.tx.eaArtifact.updateMany).toHaveBeenCalledWith({
      ...SCANNING_ARTIFACT,
      data: { status: 'REJECTED', rejectReason: 'Malicious content detected' },
    });
  });

  it('rejects content that no longer matches its digest without running a scanner', async () => {
    const h = harness();
    h.store.get.mockResolvedValue(Buffer.concat([BODY, Buffer.from('appended')]));

    await h.run();

    expect(h.scanner.scan).not.toHaveBeenCalled();
    expect(h.tx.eaArtifact.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'REJECTED', rejectReason: 'Artifact integrity check failed' },
      }),
    );
    expect(h.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EA_ARTIFACT_INTEGRITY_REJECTED' }),
    );
  });

  it('leaves a storage failure to the queue while attempts remain', async () => {
    const h = harness();
    h.store.get.mockRejectedValue(new Error(RAW_ERROR_MARKER));

    await expect(h.run([3, 0])).rejects.toThrow(RAW_ERROR_MARKER);

    expect(h.tx.artifactScan.updateMany).not.toHaveBeenCalled();
    expect(h.tx.eaArtifact.updateMany).not.toHaveBeenCalled();
    expect(h.audit.append).not.toHaveBeenCalled();
  });

  it('fails closed when the last attempt still cannot read the artifact', async () => {
    const h = harness();
    const storageError = Object.assign(new Error(`GET ${RAW_ERROR_MARKER} failed`), {
      name: 'NoSuchKey',
    });
    h.store.get.mockRejectedValue(storageError);

    await expect(h.run([3, 2])).resolves.toBeUndefined();

    expect(h.tx.eaArtifact.updateMany).toHaveBeenCalledWith({
      ...SCANNING_ARTIFACT,
      data: { status: 'REJECTED', rejectReason: 'Security scan could not be completed' },
    });
    expect(h.tx.artifactScan.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          result: 'ERROR',
          evidence: { reason: 'Artifact could not be read for scanning (NoSuchKey)' },
        }),
      }),
    );
    expect(h.audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EA_ARTIFACT_SCAN_ERROR',
        metadataSafe: { engine: 'not-run', error: 'NoSuchKey' },
      }),
    );
    expect(JSON.stringify(h.audit.append.mock.calls)).not.toContain(RAW_ERROR_MARKER);
    expect(JSON.stringify(h.logger.warn.mock.calls)).not.toContain(RAW_ERROR_MARKER);
  });

  it('fails closed when the scanner cannot complete the scan', async () => {
    const h = harness();
    h.scanner.scan.mockResolvedValue({
      engineVersion: 'clamav-local',
      result: 'error',
      scannedSha256: SHA,
    });

    await h.run();

    expect(h.tx.eaArtifact.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'REJECTED', rejectReason: 'Security scan could not be completed' },
      }),
    );
  });
});
