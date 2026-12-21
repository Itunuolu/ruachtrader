import { TerminalService } from '../src/terminal/terminal.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { CredentialAccessService } from '../src/trading-accounts/credential-access.service';
import { commandResultSchema } from '../src/terminal/dto/terminal.dto';

function createMockPrisma(): PrismaClient {
  return {
    deployment: {
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    deploymentCommand: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    terminalInstance: {
      updateMany: jest.fn(),
    },
    riskAction: {
      updateMany: jest.fn(),
    },
    tradingAccount: {
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return { append: jest.fn().mockResolvedValue('audit-id') };
}

function createMockCredentialAccess(): CredentialAccessService {
  return {
    requestAccess: jest.fn().mockResolvedValue({
      grantId: 'grant-1',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    }),
    consumeGrant: jest.fn().mockResolvedValue({ password: 'synthetic-password' }),
  } as unknown as CredentialAccessService;
}

describe('TerminalService demo boundaries', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;
  let credentialAccess: ReturnType<typeof createMockCredentialAccess>;
  let service: TerminalService;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    credentialAccess = createMockCredentialAccess();
    service = new TerminalService(prisma, audit, credentialAccess);
    (prisma.$transaction as jest.Mock).mockImplementation(
      async (callback: (tx: PrismaClient) => unknown) => callback(prisma),
    );
  });

  it('leases only the assigned active demo account credential', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      id: 'deployment-1',
      terminalInstanceId: '11111111-1111-4111-8111-111111111111',
      account: {
        id: 'account-1',
        accountNumber: '12345678',
        credential: { id: 'credential-1' },
        brokerServer: {
          name: 'Deriv-Demo',
          isDemo: true,
          broker: { name: 'Deriv', status: 'ACTIVE' },
        },
      },
    });

    const result = await service.getCredentialPackage(
      '11111111-1111-4111-8111-111111111111',
      'deployment-1',
    );

    expect(result).toEqual(
      expect.objectContaining({
        accountNumber: '12345678',
        server: 'Deriv-Demo',
        broker: 'Deriv',
        password: 'synthetic-password',
      }),
    );
    expect(credentialAccess.requestAccess).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      'account-1',
      expect.any(String),
    );
  });

  it('rejects a credential request from a different terminal instance', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      terminalInstanceId: '11111111-1111-4111-8111-111111111111',
      account: {
        credential: { id: 'credential-1' },
        brokerServer: {
          isDemo: true,
          broker: { name: 'Deriv', status: 'ACTIVE' },
        },
      },
    });

    await expect(
      service.getCredentialPackage('22222222-2222-4222-8222-222222222222', 'deployment-1'),
    ).rejects.toThrow('Deployment is not assigned to this terminal instance');
  });

  it('rejects a real broker server credential lease', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      terminalInstanceId: '11111111-1111-4111-8111-111111111111',
      account: {
        credential: { id: 'credential-1' },
        brokerServer: {
          isDemo: false,
          broker: { name: 'Deriv', status: 'ACTIVE' },
        },
      },
    });

    await expect(
      service.getCredentialPackage('11111111-1111-4111-8111-111111111111', 'deployment-1'),
    ).rejects.toThrow('Credentials are available only for the active Deriv-Demo server');
  });

  it('authorizes only the exact artifact assigned to the terminal deployment', async () => {
    (prisma.deployment.findUnique as jest.Mock).mockResolvedValue({
      terminalInstanceId: '11111111-1111-4111-8111-111111111111',
      versionId: 'version-1',
      setFileName: null,
      artifact: {
        status: 'READY',
        storageKey: 'users/u/artifacts/base.ex5',
        versions: [
          { id: 'version-1', storageKey: 'users/u/artifacts/version-1.ex5' },
          { id: 'version-2', storageKey: 'users/u/artifacts/version-2.ex5' },
        ],
        settings: null,
      },
    });

    await expect(
      service.authorizeArtifactDownload(
        '11111111-1111-4111-8111-111111111111',
        'deployment-1',
        'users/u/artifacts/version-1.ex5',
      ),
    ).resolves.toBeUndefined();

    await expect(
      service.authorizeArtifactDownload(
        '11111111-1111-4111-8111-111111111111',
        'deployment-1',
        'users/other/artifacts/version-2.ex5',
      ),
    ).rejects.toThrow('Artifact is not assigned to this deployment');
  });

  it('claims and returns the complete RT-CMD-1 signed envelope', async () => {
    const command = {
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'START_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
      issuedAt: new Date('2023-11-14T22:13:20.000Z'),
      expiresAt: new Date('2023-11-14T22:14:20.000Z'),
      payload: {
        runtimeManifestDigest: 'b'.repeat(64),
        symbol: 'EURUSD',
      },
      signature: 'a'.repeat(64),
      signatureAlgorithm: 'HMAC-SHA256-RT-CMD-1',
      signingKeyId: 'local-hmac-v1',
      nonce: '44444444-4444-4444-8444-444444444444',
      controlPlaneEpoch: 7,
      safetyEpoch: 9,
      idempotencyKeyHash: 'start-1',
      deployment: { controlPlaneEpoch: 7, safetyEpoch: 9 },
    };
    (prisma.deploymentCommand.findFirst as jest.Mock).mockResolvedValue(command);
    (prisma.deploymentCommand.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue(command);

    const result = await service.claimCommand(
      '55555555-5555-4555-8555-555555555555',
      '33333333-3333-4333-8333-333333333333',
    );

    expect(result).toEqual({
      claimed: true,
      command: {
        schema_version: 'RT-CMD-1',
        command_id: command.id,
        command_type: 'START_EA',
        deployment_id: command.deploymentId,
        terminal_id: command.terminalInstanceId,
        issued_at_ms: 1_700_000_000_000,
        expires_at_ms: 1_700_000_060_000,
        payload: command.payload,
        payload_digest: '9f6610f464d376a84a7766c118eeab20e6aae69b103d7035691b474f835715b1',
        manifest_digest: 'b'.repeat(64),
        control_plane_epoch: 7,
        safety_epoch: 9,
        nonce: command.nonce,
        idempotency_key: 'start-1',
        signature_algorithm: 'HMAC-SHA256-RT-CMD-1',
        signing_key_id: 'local-hmac-v1',
        signature: 'a'.repeat(64),
      },
    });
  });

  it('expires a queued command whose signed epochs are stale', async () => {
    (prisma.deploymentCommand.findFirst as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'START_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      controlPlaneEpoch: 6,
      safetyEpoch: 9,
      deployment: { controlPlaneEpoch: 7, safetyEpoch: 9 },
    });

    await expect(
      service.claimCommand(
        '55555555-5555-4555-8555-555555555555',
        '33333333-3333-4333-8333-333333333333',
      ),
    ).resolves.toEqual({ claimed: false });
    expect(prisma.deploymentCommand.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: { status: 'EXPIRED', errorMessage: 'Epoch mismatch' },
    });
    expect(prisma.deploymentCommand.updateMany).not.toHaveBeenCalled();
  });

  it('persists a valid published runtime manifest with the install transition', async () => {
    const digest = 'c'.repeat(64);
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'INSTALL_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    });
    (prisma.deploymentCommand.update as jest.Mock).mockResolvedValue({});
    (prisma.terminalInstance.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.deployment.update as jest.Mock).mockResolvedValue({});

    await service.reportResult('11111111-1111-4111-8111-111111111111', {
      status: 'completed',
      output: {
        operationStatus: 'installed',
        runtimeManifestDigest: digest,
        runtimeManifestGeneration: 2,
      },
    });

    expect(prisma.terminalInstance.updateMany).toHaveBeenCalledWith({
      where: {
        id: '33333333-3333-4333-8333-333333333333',
        deploymentId: '22222222-2222-4222-8222-222222222222',
        OR: [
          {
            runtimeManifestDigest: null,
            runtimeManifestGeneration: null,
          },
          {
            runtimeManifestGeneration: {
              lt: 2,
            },
          },
          {
            runtimeManifestDigest: digest,
            runtimeManifestGeneration: 2,
          },
        ],
      },
      data: {
        runtimeManifestDigest: digest,
        runtimeManifestGeneration: 2,
      },
    });
    expect(prisma.deployment.update).toHaveBeenCalledWith({
      where: { id: '22222222-2222-4222-8222-222222222222' },
      data: { status: 'STOPPED', lastError: null },
    });
  });

  it('fails installation when the runtime manifest result is malformed', async () => {
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'INSTALL_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    });
    (prisma.deploymentCommand.update as jest.Mock).mockResolvedValue({});
    (prisma.deployment.update as jest.Mock).mockResolvedValue({});

    await service.reportResult('11111111-1111-4111-8111-111111111111', {
      status: 'completed',
      output: {
        runtimeManifestDigest: 'not-a-digest',
        runtimeManifestGeneration: 0,
      },
    });

    expect(prisma.terminalInstance.updateMany).not.toHaveBeenCalled();
    expect(prisma.deploymentCommand.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: expect.objectContaining({
        status: 'FAILED',
        errorMessage: 'Terminal did not provide a valid trusted runtime manifest result',
      }),
    });
    expect(prisma.deployment.update).toHaveBeenCalledWith({
      where: { id: '22222222-2222-4222-8222-222222222222' },
      data: {
        status: 'FAILED',
        lastError: 'Terminal did not provide a valid trusted runtime manifest result',
      },
    });
  });

  it('rejects manifest persistence if terminal ownership changed', async () => {
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'INSTALL_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    });
    (prisma.deploymentCommand.update as jest.Mock).mockResolvedValue({});
    (prisma.terminalInstance.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    await expect(
      service.reportResult('11111111-1111-4111-8111-111111111111', {
        status: 'completed',
        output: {
          runtimeManifestDigest: 'd'.repeat(64),
          runtimeManifestGeneration: 1,
        },
      }),
    ).rejects.toThrow('target binding changed');
  });

  it('marks risk safety actions executed without clearing quarantine', async () => {
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType: 'STOP_EA',
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    });
    (prisma.deploymentCommand.update as jest.Mock).mockResolvedValue({});
    (prisma.riskAction.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.deployment.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    await service.reportResult('11111111-1111-4111-8111-111111111111', {
      status: 'completed',
      output: { automatedTrading: false, orders: 0 },
    });

    expect(prisma.riskAction.updateMany).toHaveBeenCalledWith({
      where: {
        targetId: '11111111-1111-4111-8111-111111111111',
        status: 'PENDING',
      },
      data: {
        status: 'EXECUTED',
        executedAt: expect.any(Date),
        result: { automatedTrading: false, orders: 0 },
        errorMessage: null,
      },
    });
    expect(prisma.deployment.updateMany).toHaveBeenCalledWith({
      where: {
        id: '22222222-2222-4222-8222-222222222222',
        status: { not: 'QUARANTINED' },
      },
      data: { status: 'STOPPED', lastError: null },
    });
  });

  function reportSafetyResult(commandType: string, output?: Record<string, unknown>) {
    (prisma.deploymentCommand.findUnique as jest.Mock).mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      commandType,
      deploymentId: '22222222-2222-4222-8222-222222222222',
      terminalInstanceId: '33333333-3333-4333-8333-333333333333',
    });
    (prisma.deploymentCommand.update as jest.Mock).mockResolvedValue({});
    (prisma.riskAction.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.deployment.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    const input =
      output === undefined
        ? { status: 'completed' as const }
        : { status: 'completed' as const, output };
    return service.reportResult('11111111-1111-4111-8111-111111111111', input);
  }

  it.each<[string, Record<string, unknown> | undefined, string]>([
    ['STOP_EA', undefined, 'Terminal did not confirm that the EA is stopped with no pending order'],
    [
      'STOP_EA',
      { operationStatus: 'stopped' },
      'Terminal did not confirm that the EA is stopped with no pending order',
    ],
    [
      'STOP_EA',
      { automatedTrading: false, orders: 2 },
      'Terminal did not confirm that the EA is stopped with no pending order',
    ],
    [
      'STOP_EA',
      { orders: 0 },
      'Terminal did not confirm that the EA is stopped with no pending order',
    ],
    [
      'DISABLE_AUTOMATED_TRADING',
      undefined,
      'Terminal did not confirm that automated trading is disabled',
    ],
    [
      'DISABLE_AUTOMATED_TRADING',
      { automatedTrading: true },
      'Terminal did not confirm that automated trading is disabled',
    ],
  ])(
    'records %s as failed when the terminal did not report what MT5 observed',
    async (commandType, output, reason) => {
      await reportSafetyResult(commandType, output);

      expect(prisma.deploymentCommand.update).toHaveBeenCalledWith({
        where: { id: '11111111-1111-4111-8111-111111111111' },
        data: expect.objectContaining({ status: 'FAILED', errorMessage: reason }),
      });
      // An unconfirmed safety command must not count as an executed risk action.
      expect(prisma.riskAction.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED', errorMessage: reason }),
        }),
      );
      expect(prisma.deployment.updateMany).not.toHaveBeenCalled();
    },
  );

  it('records a disable as executed only on the state MT5 reported', async () => {
    await reportSafetyResult('DISABLE_AUTOMATED_TRADING', { automatedTrading: false });

    expect(prisma.riskAction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'EXECUTED', result: { automatedTrading: false } }),
      }),
    );
  });
});

describe('Agent command result input', () => {
  it('bounds the failure explanation that is shown to the trader', () => {
    const explanation = (length: number) => ({
      status: 'failed',
      errorMessage: 'x'.repeat(length),
    });

    expect(commandResultSchema.safeParse(explanation(500)).success).toBe(true);
    expect(commandResultSchema.safeParse(explanation(501)).success).toBe(false);
  });
});
