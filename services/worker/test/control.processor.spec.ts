import { jest } from '@jest/globals';
import {
  buildCommandSignaturePayload,
  processControlJob,
  signCommand,
  verifyCommandSignature,
  type RtCommandSigningMaterial,
} from '../src/control.processor.js';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };

const SIGNING_KEY = 'synthetic-command-signing-key-32-bytes-minimum';
const COMMAND_ID = '11111111-1111-4111-8111-111111111111';
const DEPLOYMENT_ID = '22222222-2222-4222-8222-222222222222';
const TERMINAL_ID = '33333333-3333-4333-8333-333333333333';
const NONCE = '44444444-4444-4444-8444-444444444444';
const MANIFEST_DIGEST = 'b'.repeat(64);

function signingMaterial(
  overrides: Partial<RtCommandSigningMaterial> = {},
): RtCommandSigningMaterial {
  const payload = { runtimeManifestDigest: MANIFEST_DIGEST, symbol: 'EURUSD' };
  return {
    commandId: COMMAND_ID,
    commandType: 'START_EA',
    deploymentId: DEPLOYMENT_ID,
    terminalId: TERMINAL_ID,
    issuedAtMs: 1_700_000_000_000,
    expiresAtMs: 1_700_000_060_000,
    payload,
    payloadDigest: '9f6610f464d376a84a7766c118eeab20e6aae69b103d7035691b474f835715b1',
    manifestDigest: MANIFEST_DIGEST,
    controlPlaneEpoch: 7,
    safetyEpoch: 9,
    nonce: NONCE,
    idempotencyKey: 'start-1',
    signingKeyId: 'local-hmac-v1',
    ...overrides,
  };
}

describe('control command signing and assignment', () => {
  it('uses a fixed canonical envelope and domain-separated signature', () => {
    const material = signingMaterial();
    expect(buildCommandSignaturePayload(material)).toContain('"schema_version":"RT-CMD-1"');
    expect(signCommand(material, SIGNING_KEY)).toBe(
      '4bf56e16c1c7ce18ea7c235d8e1bab00650a08ea0ee81563d3a988edf0300d69',
    );
  });

  it('rejects payload and epoch tampering', () => {
    const material = signingMaterial();
    const signature = signCommand(material, SIGNING_KEY);

    expect(verifyCommandSignature(material, SIGNING_KEY, signature)).toBe(true);
    expect(
      verifyCommandSignature(
        { ...material, safetyEpoch: material.safetyEpoch + 1 },
        SIGNING_KEY,
        signature,
      ),
    ).toBe(false);
    expect(() =>
      verifyCommandSignature(
        {
          ...material,
          payload: { ...material.payload, symbol: 'GBPUSD' },
        },
        SIGNING_KEY,
        signature,
      ),
    ).toThrow('payload digest');
  });

  it('signs every security-relevant field for its assigned terminal', async () => {
    const now = Date.now();
    const issuedAt = new Date(now - 1_000);
    const expiresAt = new Date(now + 60_000);
    const updateMany = jest
      .fn<(input: unknown) => Promise<{ count: number }>>()
      .mockResolvedValue({ count: 1 });
    const findUnique = jest.fn<(input: unknown) => Promise<unknown>>().mockResolvedValue({
      id: COMMAND_ID,
      deploymentId: DEPLOYMENT_ID,
      commandType: 'PROVISION',
      status: 'CREATED',
      issuedAt,
      expiresAt,
      payload: { brokerEnvironment: 'DERIV_DEMO' },
      idempotencyKeyHash: 'provision-1',
      controlPlaneEpoch: 3,
      safetyEpoch: 5,
      nonce: NONCE,
      deployment: { terminalInstanceId: TERMINAL_ID },
    });
    const prisma = {
      deploymentCommand: {
        findUnique,
        updateMany,
      },
    } as unknown as PrismaClient;
    const audit = {
      append: jest.fn<(input: unknown) => Promise<string>>().mockResolvedValue('audit-id'),
    } as AuditSink;

    await processControlJob(
      {
        commandId: COMMAND_ID,
        deploymentId: DEPLOYMENT_ID,
        commandType: 'PROVISION',
      },
      prisma,
      audit,
      SIGNING_KEY,
    );

    const updateInput = updateMany.mock.calls[0]?.[0] as
      | {
          data: {
            signature: string;
            signatureAlgorithm: string;
            signingKeyId: string;
            nonce: string;
          };
        }
      | undefined;
    if (!updateInput) {
      throw new Error('Expected command update call');
    }
    expect(updateInput.data.signatureAlgorithm).toBe('HMAC-SHA256-RT-CMD-1');
    expect(updateInput.data.signingKeyId).toBe('local-hmac-v1');
    expect(updateInput.data.nonce).toBe(NONCE);
    expect(
      verifyCommandSignature(
        {
          commandId: COMMAND_ID,
          commandType: 'PROVISION',
          deploymentId: DEPLOYMENT_ID,
          terminalId: TERMINAL_ID,
          issuedAtMs: issuedAt.getTime(),
          expiresAtMs: expiresAt.getTime(),
          payload: { brokerEnvironment: 'DERIV_DEMO' },
          payloadDigest: 'b38caae76ea2f75f7862059a878ba1bced5ba4e085cd380a122aa704426df82f',
          manifestDigest: null,
          controlPlaneEpoch: 3,
          safetyEpoch: 5,
          nonce: NONCE,
          idempotencyKey: 'provision-1',
          signingKeyId: 'local-hmac-v1',
        },
        SIGNING_KEY,
        updateInput.data.signature,
      ),
    ).toBe(true);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: COMMAND_ID, status: 'CREATED' },
        data: expect.objectContaining({
          terminalInstanceId: TERMINAL_ID,
          status: 'QUEUED',
        }),
      }),
    );
  });

  it('treats delivery of an already queued complete command as an idempotent retry', async () => {
    const prisma = {
      deploymentCommand: {
        findUnique: jest.fn<(input: unknown) => Promise<unknown>>().mockResolvedValue({
          id: COMMAND_ID,
          deploymentId: DEPLOYMENT_ID,
          commandType: 'START_EA',
          status: 'QUEUED',
          terminalInstanceId: TERMINAL_ID,
          issuedAt: new Date('2026-07-28T12:00:00.000Z'),
          expiresAt: new Date('2026-07-28T12:01:00.000Z'),
          signature: 'a'.repeat(64),
          signatureAlgorithm: 'HMAC-SHA256-RT-CMD-1',
          signingKeyId: 'local-hmac-v1',
          nonce: NONCE,
          deployment: { terminalInstanceId: TERMINAL_ID },
        }),
        updateMany: jest.fn<(input: unknown) => Promise<unknown>>(),
      },
    } as unknown as PrismaClient;
    const audit = {
      append: jest.fn(),
    } as unknown as AuditSink;

    await expect(
      processControlJob(
        {
          commandId: COMMAND_ID,
          deploymentId: DEPLOYMENT_ID,
          commandType: 'START_EA',
        },
        prisma,
        audit,
        SIGNING_KEY,
      ),
    ).resolves.toEqual({ commandId: COMMAND_ID });
    expect(prisma.deploymentCommand.updateMany).not.toHaveBeenCalled();
    expect(audit.append).not.toHaveBeenCalled();
  });

  it('does not overwrite a command signed concurrently by another worker', async () => {
    const now = Date.now();
    const findUnique = jest
      .fn<(input: unknown) => Promise<unknown>>()
      .mockResolvedValueOnce({
        id: COMMAND_ID,
        deploymentId: DEPLOYMENT_ID,
        commandType: 'STOP_EA',
        status: 'CREATED',
        terminalInstanceId: TERMINAL_ID,
        issuedAt: new Date(now - 1_000),
        expiresAt: new Date(now + 60_000),
        payload: {},
        idempotencyKeyHash: 'stop-1',
        controlPlaneEpoch: 3,
        safetyEpoch: 5,
        nonce: NONCE,
        deployment: { terminalInstanceId: TERMINAL_ID },
      })
      .mockResolvedValueOnce({ status: 'QUEUED' });
    const prisma = {
      deploymentCommand: {
        findUnique,
        updateMany: jest
          .fn<(input: unknown) => Promise<{ count: number }>>()
          .mockResolvedValue({ count: 0 }),
      },
    } as unknown as PrismaClient;
    const audit = {
      append: jest.fn(),
    } as unknown as AuditSink;

    await expect(
      processControlJob(
        {
          commandId: COMMAND_ID,
          deploymentId: DEPLOYMENT_ID,
          commandType: 'STOP_EA',
        },
        prisma,
        audit,
        SIGNING_KEY,
      ),
    ).resolves.toEqual({ commandId: COMMAND_ID });
    expect(audit.append).not.toHaveBeenCalled();
  });
});
