import crypto from 'node:crypto';
import type { PrismaClient, CommandStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import {
  RT_COMMAND_AUTHENTICATION_DOMAIN,
  RT_COMMAND_SIGNATURE_ALGORITHM,
  RT_COMMAND_SIGNING_KEY_ID,
  buildRtCommandSignaturePayload,
  computeRtCommandPayloadDigest,
  extractRtCommandManifestDigest,
  type RtCommandSignatureInput,
} from '@ruach/contracts';

const SIGNATURE = /^[0-9a-f]{64}$/;

export interface ControlJobData {
  commandId: string;
  deploymentId: string;
  commandType: string;
}

export interface RtCommandSigningMaterial extends RtCommandSignatureInput {
  readonly payload: Record<string, unknown>;
}

function signingKeyBytes(signingKey: string): Buffer {
  const encoded = Buffer.from(signingKey, 'utf8');
  if (encoded.length < 32) {
    throw new Error('COMMAND_SIGNING_KEY must contain at least 32 UTF-8 bytes');
  }
  return encoded;
}

export function buildCommandSignaturePayload(material: RtCommandSigningMaterial): string {
  const observedPayloadDigest = computeRtCommandPayloadDigest(material.payload);
  if (observedPayloadDigest !== material.payloadDigest) {
    throw new Error('RT command payload digest does not match its payload');
  }
  const observedManifestDigest = extractRtCommandManifestDigest(material.payload);
  if (observedManifestDigest !== material.manifestDigest) {
    throw new Error('RT command manifest digest does not match its payload');
  }
  return buildRtCommandSignaturePayload(material);
}

export function signCommand(material: RtCommandSigningMaterial, signingKey: string): string {
  const canonical = buildCommandSignaturePayload(material);
  return crypto
    .createHmac('sha256', signingKeyBytes(signingKey))
    .update(RT_COMMAND_AUTHENTICATION_DOMAIN, 'utf8')
    .update(canonical, 'utf8')
    .digest('hex');
}

export function verifyCommandSignature(
  material: RtCommandSigningMaterial,
  signingKey: string,
  signature: string,
): boolean {
  if (!SIGNATURE.test(signature)) return false;
  const expected = signCommand(material, signingKey);
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
}

export async function processControlJob(
  jobData: ControlJobData,
  prisma: PrismaClient,
  auditSink: AuditSink,
  signingKey: string,
): Promise<{ commandId: string }> {
  const { commandId, deploymentId, commandType } = jobData;

  const command = await prisma.deploymentCommand.findUnique({
    where: { id: commandId },
    include: { deployment: { select: { terminalInstanceId: true } } },
  });

  if (!command || command.deploymentId !== deploymentId || command.commandType !== commandType) {
    throw new Error('Control job does not match its deployment command');
  }
  if (command.status === ('QUEUED' as CommandStatus)) {
    if (
      command.terminalInstanceId === null ||
      command.issuedAt === null ||
      command.expiresAt === null ||
      command.signature === null ||
      command.signatureAlgorithm !== RT_COMMAND_SIGNATURE_ALGORITHM ||
      command.signingKeyId !== RT_COMMAND_SIGNING_KEY_ID ||
      command.nonce === null
    ) {
      throw new Error('Queued command is missing a complete signed envelope');
    }
    return { commandId: command.id };
  }
  if (command.status !== ('CREATED' as CommandStatus)) {
    throw new Error('Control job command is not signable');
  }

  let terminalInstanceId = command.deployment.terminalInstanceId;
  if (!terminalInstanceId) {
    const availableInstance = await prisma.terminalInstance.findFirst({
      where: {
        status: 'ONLINE',
        deploymentId: null,
        deployments: { none: {} },
        host: { status: 'ONLINE' },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!availableInstance) {
      throw new Error('No healthy unassigned terminal instance is available');
    }
    terminalInstanceId = availableInstance.id;
    await prisma.$transaction([
      prisma.terminalInstance.update({
        where: { id: terminalInstanceId },
        data: { deploymentId },
      }),
      prisma.deployment.update({
        where: { id: deploymentId },
        data: { terminalInstanceId },
      }),
    ]);
  }

  const now = Date.now();
  const payload = (command.payload as Record<string, unknown> | null) ?? {};
  const issuedAt = command.issuedAt ?? new Date(now);
  const expiresAt = command.expiresAt ?? new Date(now + 3_600_000);
  const issuedAtMs = issuedAt.getTime();
  const expiresAtMs = expiresAt.getTime();
  if (
    expiresAtMs <= issuedAtMs ||
    expiresAtMs - issuedAtMs > 3_600_000 ||
    issuedAtMs > now + 5_000 ||
    expiresAtMs <= now
  ) {
    throw new Error('Control job command validity window is invalid');
  }
  const payloadDigest = computeRtCommandPayloadDigest(payload);
  const manifestDigest = extractRtCommandManifestDigest(payload);
  const nonce = command.nonce ?? crypto.randomUUID();
  const material: RtCommandSigningMaterial = {
    commandId: command.id,
    commandType,
    deploymentId,
    terminalId: terminalInstanceId,
    issuedAtMs,
    expiresAtMs,
    payload,
    payloadDigest,
    manifestDigest,
    controlPlaneEpoch: command.controlPlaneEpoch,
    safetyEpoch: command.safetyEpoch,
    nonce,
    idempotencyKey: command.idempotencyKeyHash,
    signingKeyId: RT_COMMAND_SIGNING_KEY_ID,
  };
  const signature = signCommand(material, signingKey);

  const transition = await prisma.deploymentCommand.updateMany({
    where: { id: command.id, status: 'CREATED' as CommandStatus },
    data: {
      issuedAt,
      expiresAt,
      signature,
      signatureAlgorithm: RT_COMMAND_SIGNATURE_ALGORITHM,
      signingKeyId: RT_COMMAND_SIGNING_KEY_ID,
      nonce,
      terminalInstanceId,
      status: 'QUEUED' as CommandStatus,
    },
  });
  if (transition.count !== 1) {
    const concurrent = await prisma.deploymentCommand.findUnique({
      where: { id: command.id },
      select: { status: true },
    });
    if (concurrent?.status === ('QUEUED' as CommandStatus)) {
      return { commandId: command.id };
    }
    throw new Error('Control job command state changed before it could be signed');
  }

  await auditSink.append({
    action: 'DEPLOYMENT_COMMAND_SIGNED',
    actorType: 'SYSTEM',
    targetType: 'DEPLOYMENT_COMMAND',
    targetId: command.id,
    outcome: 'SUCCEEDED',
    metadataSafe: {
      deploymentId,
      commandType,
      payloadDigest,
      manifestBound: manifestDigest !== null,
      controlPlaneEpoch: command.controlPlaneEpoch,
      safetyEpoch: command.safetyEpoch,
    },
  });

  return { commandId: command.id };
}
