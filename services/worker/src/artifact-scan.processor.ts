import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFile, unlink } from 'node:fs/promises';
import { JsonLogger } from '@ruach/observability';
import { loadWorkerEnvironment } from './environment.js';
import { getPrismaClient } from '@ruach/database';
import { PrismaAuditSink } from '@ruach/audit';
import { ClamAvScanner, MockScanner, type MalwareScanner } from '@ruach/malware-scanner';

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
          data: {
            result: 'ERROR',
            scannerName: 'integrity-check',
            scannedAt: new Date(),
            evidence: { reason: 'SHA-256 mismatch' },
          },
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
          data: {
            result: 'CLEAN',
            scannerName: evidence.engineVersion,
            scannedAt: new Date(),
          },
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
          data: {
            result: 'MALICIOUS',
            scannerName: evidence.engineVersion,
            scannedAt: new Date(),
            virusName: evidence.virusName ?? null,
          },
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
