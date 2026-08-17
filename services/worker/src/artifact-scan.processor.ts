import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFile, unlink } from 'node:fs/promises';
import { JsonLogger } from '@ruach/observability';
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

async function processArtifactScan(job: {
  data: { eaVersionId: string; storageKey: string; sha256: string };
  id?: string;
}): Promise<void> {
  const logger = new JsonLogger('ruach-artifact-scan');
  const env = loadWorkerEnvironment();
  const prisma = getPrismaClient();
  const auditSink = new PrismaAuditSink(prisma);
  const s3 = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_WORKER_ACCESS_KEY,
      secretAccessKey: env.S3_WORKER_SECRET_KEY,
    },
    forcePathStyle: true,
  });
  const scanner = await createScanner(env);

  const tmpFile = join(tmpdir(), `ruach-scan-${randomBytes(8).toString('hex')}`);
  try {
    const command = new GetObjectCommand({
      Bucket: env.MINIO_BUCKET,
      Key: job.data.storageKey,
    });
    const response = await s3.send(command);
    if (!response.Body) {
      throw new Error('Artifact object returned no body');
    }
    const body = Buffer.from(await response.Body.transformToByteArray());
    await writeFile(tmpFile, body);

    const computedSha256 = createHash('sha256').update(body).digest('hex');
    const versionId = job.data.eaVersionId;

    if (!artifactDigestMatches(body, job.data.sha256)) {
      await prisma.$transaction(async (tx) => {
        const version = await tx.eaVersion.findUnique({
          where: { id: versionId },
          include: { eaArtifact: true },
        });
        if (!version) return;

        await tx.artifactScan.updateMany({
          where: { eaVersionId: versionId },
          data: buildIntegrityMismatchRow(new Date()),
        });
        await tx.eaArtifact.update({
          where: { id: version.eaArtifactId },
          data: { status: 'REJECTED', rejectReason: 'Artifact integrity check failed' },
        });
      });

      await auditSink.append({
        action: 'EA_ARTIFACT_INTEGRITY_REJECTED',
        actorType: 'SYSTEM',
        targetType: 'EA_VERSION',
        targetId: versionId,
        outcome: 'FAILED',
        metadataSafe: {
          expectedSha256: job.data.sha256,
          computedSha256,
        },
      });
      logger.warn('scan_integrity_rejected', { eaVersionId: versionId });
      return;
    }

    const evidence = await scanner.scan({
      objectVersion: tmpFile,
      sha256: computedSha256,
    });

    if (evidence.result === 'clean') {
      await prisma.$transaction(async (tx) => {
        const version = await tx.eaVersion.findUnique({
          where: { id: versionId },
          include: { eaArtifact: true },
        });
        if (!version) return;

        await tx.artifactScan.updateMany({
          where: { eaVersionId: versionId },
          data: buildScanRowUpdate(evidence, new Date()),
        });

        if (version.eaArtifact.status === 'SCANNING') {
          await tx.eaArtifact.update({
            where: { id: version.eaArtifactId },
            data: { status: 'READY' },
          });
        }
      });

      await auditSink.append({
        action: 'EA_ARTIFACT_SCAN_CLEAN',
        actorType: 'SYSTEM',
        targetType: 'EA_VERSION',
        targetId: versionId,
        outcome: 'SUCCEEDED',
        metadataSafe: { engine: evidence.engineVersion, sha256: computedSha256 },
      });

      logger.info('scan_clean', {
        eaVersionId: versionId,
        engine: evidence.engineVersion,
      });
    } else if (evidence.result === 'malicious') {
      await prisma.$transaction(async (tx) => {
        const version = await tx.eaVersion.findUnique({
          where: { id: versionId },
          include: { eaArtifact: true },
        });
        if (!version) return;

        await tx.artifactScan.updateMany({
          where: { eaVersionId: versionId },
          data: buildScanRowUpdate(evidence, new Date()),
        });

        await tx.eaArtifact.update({
          where: { id: version.eaArtifactId },
          data: { status: 'REJECTED', rejectReason: 'Malicious content detected' },
        });
      });

      await auditSink.append({
        action: 'EA_ARTIFACT_SCAN_MALICIOUS',
        actorType: 'SYSTEM',
        targetType: 'EA_VERSION',
        targetId: versionId,
        outcome: 'FAILED',
        metadataSafe: { engine: evidence.engineVersion, virusName: evidence.virusName },
      });

      logger.warn('scan_malicious', {
        eaVersionId: versionId,
        virusName: evidence.virusName,
      });
    } else {
      // Scan could not be completed (scanner error/timeout/unavailable).
      // Fail closed: never leave the artifact stuck in SCANNING and never let
      // it fall through to READY. Move it to a terminal REJECTED state with a
      // clear reason so the UI can surface it and the user can retry by
      // re-uploading. (A future improvement could retry transient errors a few
      // times before this terminal rejection.)
      await prisma.$transaction(async (tx) => {
        const version = await tx.eaVersion.findUnique({
          where: { id: versionId },
          include: { eaArtifact: true },
        });
        if (!version) return;

        await tx.artifactScan.updateMany({
          where: { eaVersionId: versionId },
          data: buildScanRowUpdate(evidence, new Date()),
        });

        if (version.eaArtifact.status === 'SCANNING') {
          await tx.eaArtifact.update({
            where: { id: version.eaArtifactId },
            data: {
              status: 'REJECTED',
              rejectReason: 'Security scan could not be completed',
            },
          });
        }
      });

      await auditSink.append({
        action: 'EA_ARTIFACT_SCAN_ERROR',
        actorType: 'SYSTEM',
        targetType: 'EA_VERSION',
        targetId: versionId,
        outcome: 'FAILED',
        metadataSafe: { engine: evidence.engineVersion ?? 'unknown' },
      });

      logger.warn('scan_error', { eaVersionId: versionId });
    }
  } finally {
    try {
      await unlink(tmpFile);
    } catch {
      // ignore cleanup errors
    }
    await prisma.$disconnect();
  }
}

export { processArtifactScan };
