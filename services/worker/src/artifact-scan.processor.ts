import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unlink, writeFile } from 'node:fs/promises';
import { JsonLogger } from '@ruach/observability';
import type { AuditSink } from '@ruach/audit';
import type { PrismaClient } from '@ruach/database';
import { loadWorkerEnvironment } from './environment.js';
import { getPrismaClient } from '@ruach/database';
import { PrismaAuditSink } from '@ruach/audit';
import {
  ClamAvScanner,
  MockScanner,
  type MalwareScanEvidence,
  type MalwareScanner,
} from '@ruach/malware-scanner';

async function createScanner(
  env: ReturnType<typeof loadWorkerEnvironment>,
): Promise<MalwareScanner> {
  if (env.CLAMAV_DISABLE) {
    return new MockScanner();
  }
  return new ClamAvScanner(env.CLAMAV_HOST, env.CLAMAV_PORT, env.CLAMAV_TIMEOUT_MS);
}

export function artifactDigestMatches(body: Buffer, expectedSha256: string): boolean {
  const computedSha256 = createHash('sha256').update(body).digest('hex');
  return computedSha256 === expectedSha256.toLowerCase();
}

/** The columns written to an `artifact_scans` row once a scan reaches a verdict. */
export interface ArtifactScanRowUpdate {
  readonly result: 'CLEAN' | 'MALICIOUS' | 'ERROR';
  readonly scannerName: string;
  readonly scannedAt: Date;
  readonly evidence?: Record<string, string>;
}

/**
 * Builds the scan row for a completed scan.
 *
 * Exported so the payload can be asserted against the generated field enum,
 * which is the only place a bad column name can be caught. Prisma types
 * `updateMany` as `<T extends Args>(args: SelectSubset<T, Args>)`, so the
 * contents of `data` are inferred generically and never excess-property
 * checked: a field that is not a column compiles cleanly and throws only when
 * the query runs. A detection used to write `virusName`, which `ArtifactScan`
 * has no column for, so every malicious verdict aborted its transaction and
 * left the artifact short of a terminal state — never rejected, never recorded,
 * retried forever. The mock scanner only ever returns clean, so nothing
 * exercised it.
 */
export function buildScanRowUpdate(
  evidence: MalwareScanEvidence,
  scannedAt: Date,
): ArtifactScanRowUpdate {
  if (evidence.result === 'clean') {
    return { result: 'CLEAN', scannerName: evidence.engineVersion, scannedAt };
  }

  if (evidence.result === 'malicious') {
    return {
      result: 'MALICIOUS',
      scannerName: evidence.engineVersion,
      scannedAt,
      // The signature name is scanner evidence, not a column of its own.
      evidence: { virusName: evidence.virusName ?? 'unknown' },
    };
  }

  return {
    result: 'ERROR',
    scannerName: evidence.engineVersion ?? 'scan-error',
    scannedAt,
    evidence: { reason: 'Scanner did not return a clean or malicious verdict' },
  };
}

/** The scan row for content that changed between verification and scanning. */
export function buildIntegrityMismatchRow(scannedAt: Date): ArtifactScanRowUpdate {
  return {
    result: 'ERROR',
    scannerName: 'integrity-check',
    scannedAt,
    evidence: { reason: 'SHA-256 mismatch' },
  };
}

/** What the scan found, decided before anything is written. */
export type ScanOutcome =
  | {
      readonly kind: 'INTEGRITY_MISMATCH';
      readonly expectedSha256: string;
      readonly computedSha256: string;
    }
  | { readonly kind: 'CLEAN'; readonly evidence: MalwareScanEvidence }
  | { readonly kind: 'MALICIOUS'; readonly evidence: MalwareScanEvidence }
  | { readonly kind: 'SCANNER_ERROR'; readonly evidence: MalwareScanEvidence }
  | { readonly kind: 'SCAN_NOT_RUN'; readonly errorName: string };

/** Everything a verdict writes, so the verdicts can be checked without a database. */
export interface ScanEffect {
  readonly scanRow: ArtifactScanRowUpdate;
  /** Absent only for a clean scan, which is what makes the artifact usable. */
  readonly rejection?: { readonly reason: string };
  readonly audit: {
    readonly action: string;
    readonly outcome: 'SUCCEEDED' | 'FAILED';
    readonly metadataSafe: Record<string, string | undefined>;
  };
  readonly log: { readonly level: 'info' | 'warn'; readonly event: string };
}

/**
 * Fail closed. Every outcome other than clean is a rejection, and a scan that
 * could not even read the artifact is one too: an artifact must never stay
 * in SCANNING because a worker, a bucket or a scanner was unavailable.
 */
export function scanEffect(outcome: ScanOutcome, scannedAt: Date): ScanEffect {
  switch (outcome.kind) {
    case 'INTEGRITY_MISMATCH':
      return {
        scanRow: buildIntegrityMismatchRow(scannedAt),
        rejection: { reason: 'Artifact integrity check failed' },
        audit: {
          action: 'EA_ARTIFACT_INTEGRITY_REJECTED',
          outcome: 'FAILED',
          metadataSafe: {
            expectedSha256: outcome.expectedSha256,
            computedSha256: outcome.computedSha256,
          },
        },
        log: { level: 'warn', event: 'scan_integrity_rejected' },
      };
    case 'CLEAN':
      return {
        scanRow: buildScanRowUpdate(outcome.evidence, scannedAt),
        audit: {
          action: 'EA_ARTIFACT_SCAN_CLEAN',
          outcome: 'SUCCEEDED',
          metadataSafe: { engine: outcome.evidence.engineVersion },
        },
        log: { level: 'info', event: 'scan_clean' },
      };
    case 'MALICIOUS':
      return {
        scanRow: buildScanRowUpdate(outcome.evidence, scannedAt),
        rejection: { reason: 'Malicious content detected' },
        audit: {
          action: 'EA_ARTIFACT_SCAN_MALICIOUS',
          outcome: 'FAILED',
          metadataSafe: {
            engine: outcome.evidence.engineVersion,
            virusName: outcome.evidence.virusName,
          },
        },
        log: { level: 'warn', event: 'scan_malicious' },
      };
    case 'SCANNER_ERROR':
      return {
        scanRow: buildScanRowUpdate(outcome.evidence, scannedAt),
        rejection: { reason: 'Security scan could not be completed' },
        audit: {
          action: 'EA_ARTIFACT_SCAN_ERROR',
          outcome: 'FAILED',
          metadataSafe: { engine: outcome.evidence.engineVersion },
        },
        log: { level: 'warn', event: 'scan_error' },
      };
    case 'SCAN_NOT_RUN':
      return {
        scanRow: {
          result: 'ERROR',
          scannerName: 'not-run',
          scannedAt,
          evidence: { reason: `Artifact could not be read for scanning (${outcome.errorName})` },
        },
        rejection: { reason: 'Security scan could not be completed' },
        audit: {
          action: 'EA_ARTIFACT_SCAN_ERROR',
          outcome: 'FAILED',
          metadataSafe: { engine: 'not-run', error: outcome.errorName },
        },
        log: { level: 'warn', event: 'scan_not_run' },
      };
  }
}

/** A short, safe classification: an error name, never a message that could hold a URL. */
function errorName(error: unknown): string {
  return (error instanceof Error ? error.name : 'UnknownError').slice(0, 64);
}

async function applyScanEffect(
  prisma: PrismaClient,
  auditSink: AuditSink,
  versionId: string,
  effect: ScanEffect,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const version = await tx.eaVersion.findUnique({
      where: { id: versionId },
      select: { eaArtifactId: true },
    });
    if (!version) return;

    await tx.artifactScan.updateMany({
      where: { eaVersionId: versionId },
      data: effect.scanRow,
    });
    // Only an artifact still waiting for this scan is moved. One the user
    // deleted meanwhile stays deleted, whatever the scan found.
    const artifact = { where: { id: version.eaArtifactId, status: 'SCANNING' as const } };
    if (effect.rejection) {
      await tx.eaArtifact.updateMany({
        ...artifact,
        data: { status: 'REJECTED', rejectReason: effect.rejection.reason },
      });
    } else {
      await tx.eaArtifact.updateMany({ ...artifact, data: { status: 'READY' } });
    }
  });

  await auditSink.append({
    action: effect.audit.action,
    actorType: 'SYSTEM',
    targetType: 'EA_VERSION',
    targetId: versionId,
    outcome: effect.audit.outcome,
    metadataSafe: effect.audit.metadataSafe,
  });
}

/** Reads one artifact object. Resolves to null when storage returns no body. */
export interface ArtifactObjectStore {
  get(storageKey: string): Promise<Buffer | null>;
}

export interface ArtifactScanDependencies {
  readonly prisma: PrismaClient;
  readonly auditSink: AuditSink;
  readonly objectStore: ArtifactObjectStore;
  readonly createScanner: () => Promise<MalwareScanner>;
  readonly logger: Pick<JsonLogger, 'info' | 'warn'>;
  /** Where the artifact is placed for the scanner. Removed afterwards. */
  readonly tmpFile: string;
}

export interface ArtifactScanJob {
  readonly data: { eaVersionId: string; storageKey: string; sha256: string };
  readonly id?: string;
  /** BullMQ counts this from zero until the attempt has finished. */
  readonly attemptsMade?: number;
  readonly attempts?: number;
}

export function isFinalScanAttempt(
  job: Pick<ArtifactScanJob, 'attemptsMade' | 'attempts'>,
): boolean {
  return (job.attemptsMade ?? 0) + 1 >= (job.attempts ?? 1);
}

/**
 * Scans one artifact version and records the verdict in the same transaction
 * that moves the artifact. A storage or scanner failure is left to the queue
 * to retry, except on the last attempt, which fails closed like any other
 * uncompleted scan instead of leaving the artifact in SCANNING for good.
 */
export async function runArtifactScan(
  job: ArtifactScanJob,
  deps: ArtifactScanDependencies,
): Promise<void> {
  const versionId = job.data.eaVersionId;
  try {
    let outcome: ScanOutcome;
    try {
      const body = await deps.objectStore.get(job.data.storageKey);
      if (body === null) {
        throw new Error('Artifact object returned no body');
      }
      await writeFile(deps.tmpFile, body);
      const computedSha256 = createHash('sha256').update(body).digest('hex');

      if (!artifactDigestMatches(body, job.data.sha256)) {
        outcome = {
          kind: 'INTEGRITY_MISMATCH',
          expectedSha256: job.data.sha256,
          computedSha256,
        };
      } else {
        const scanner = await deps.createScanner();
        const evidence = await scanner.scan({
          objectVersion: deps.tmpFile,
          sha256: computedSha256,
        });
        outcome =
          evidence.result === 'clean'
            ? { kind: 'CLEAN', evidence }
            : evidence.result === 'malicious'
              ? { kind: 'MALICIOUS', evidence }
              : { kind: 'SCANNER_ERROR', evidence };
      }
    } catch (error) {
      if (!isFinalScanAttempt(job)) throw error;
      outcome = { kind: 'SCAN_NOT_RUN', errorName: errorName(error) };
    }

    const effect = scanEffect(outcome, new Date());
    await applyScanEffect(deps.prisma, deps.auditSink, versionId, effect);
    deps.logger[effect.log.level](effect.log.event, {
      eaVersionId: versionId,
      ...effect.audit.metadataSafe,
    });
  } finally {
    await unlink(deps.tmpFile).catch(() => undefined);
  }
}

async function processArtifactScan(job: ArtifactScanJob): Promise<void> {
  const env = loadWorkerEnvironment();
  const prisma = getPrismaClient();
  const s3 = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_WORKER_ACCESS_KEY,
      secretAccessKey: env.S3_WORKER_SECRET_KEY,
    },
    forcePathStyle: true,
  });
  const objectStore: ArtifactObjectStore = {
    get: async (storageKey) => {
      const response = await s3.send(
        new GetObjectCommand({ Bucket: env.MINIO_BUCKET, Key: storageKey }),
      );
      if (!response.Body) return null;
      return Buffer.from(await response.Body.transformToByteArray());
    },
  };

  try {
    await runArtifactScan(job, {
      prisma,
      auditSink: new PrismaAuditSink(prisma),
      objectStore,
      createScanner: () => createScanner(env),
      logger: new JsonLogger('ruach-artifact-scan'),
      tmpFile: join(tmpdir(), `ruach-scan-${randomBytes(8).toString('hex')}`),
    });
  } finally {
    await prisma.$disconnect();
  }
}

export { processArtifactScan };
