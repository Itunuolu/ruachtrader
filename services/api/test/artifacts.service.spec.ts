import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { Queue } from 'bullmq';
import { ArtifactsService } from '../src/artifacts/artifacts.service';
import type { StorageService } from '../src/artifacts/storage.service';
import { buildSyntheticEx5, buildSyntheticEx5WithModuleReference } from './helpers/synthetic-ex5';

function harness(body: Buffer, owner = 'user-1') {
  const prisma = {
    eaArtifact: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'artifact-1',
        userId: owner,
        status: 'PENDING',
        settings: {
          id: 'settings-1',
          storageKey: `users/${owner}/artifacts/settings.set`,
          fileSizeBytes: body.length,
        },
      }),
    },
    eaSettingsArtifact: { update: jest.fn().mockResolvedValue({}) },
  } as unknown as PrismaClient;
  const audit = { append: jest.fn().mockResolvedValue('audit-1') } as AuditSink;
  const storage = {
    getObject: jest.fn().mockResolvedValue({ body, contentLength: body.length }),
  } as unknown as StorageService;
  const service = new ArtifactsService(prisma, audit, {} as Queue, storage);
  return { prisma, audit, storage, service };
}

describe('settings artifact finalization', () => {
  it('hashes and admits a validated owner-isolated settings object', async () => {
    const body = Buffer.from('Lots=0.10\nUseStopLoss=true');
    const { prisma, audit, service } = harness(body);

    const result = await service.verifySettings('user-1', 'artifact-1');

    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(prisma.eaSettingsArtifact.update).toHaveBeenCalledWith({
      where: { id: 'settings-1' },
      data: { sha256: result.sha256 },
    });
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EA_SETTINGS_VERIFIED',
        targetOwnerUserId: 'user-1',
      }),
    );
    expect(JSON.stringify((audit.append as jest.Mock).mock.calls)).not.toContain(body.toString());
  });

  it('rejects unsafe settings without persisting a digest', async () => {
    const { prisma, service } = harness(Buffer.from('Endpoint=https://attacker.example.test'));

    await expect(service.verifySettings('user-1', 'artifact-1')).rejects.toThrow(
      'unsupported external path or URL',
    );
    expect(prisma.eaSettingsArtifact.update).not.toHaveBeenCalled();
  });

  it('rejects cross-user finalization before reading the object', async () => {
    const { storage, service } = harness(Buffer.from('Lots=0.10'), 'user-2');

    await expect(service.verifySettings('user-1', 'artifact-1')).rejects.toThrow();
    expect(storage.getObject).not.toHaveBeenCalled();
  });
});

function ex5Harness(body: Buffer, owner = 'user-1', sameUserDuplicate = false) {
  const artifact = {
    id: 'artifact-1',
    userId: owner,
    status: 'PENDING',
    storageKey: `users/${owner}/artifacts/ea.ex5`,
    fileSizeBytes: body.length,
    versions: [],
  };
  const prisma = {
    eaArtifact: {
      findUnique: jest.fn().mockResolvedValue(artifact),
      findFirst: jest
        .fn()
        .mockResolvedValue(
          sameUserDuplicate ? { id: 'artifact-2', userId: owner, sha256: 'known-sha' } : null,
        ),
      update: jest.fn().mockResolvedValue({}),
    },
    eaVersion: { create: jest.fn().mockResolvedValue({ id: 'version-1' }) },
    artifactScan: { create: jest.fn().mockResolvedValue({}) },
    outboxMessage: {
      create: jest.fn().mockResolvedValue({
        id: 'outbox-1',
        eventType: 'EA_VERSION_SCAN_REQUESTED',
        queueName: 'ruach-ea-scan',
        jobName: 'scan',
        jobId: 'scan-version-1',
        payload: { eaVersionId: 'version-1' },
        jobOptions: {},
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn().mockImplementation((fn) => fn(prisma)),
  } as unknown as PrismaClient;
  const audit = { append: jest.fn().mockResolvedValue('audit-1') } as AuditSink;
  const storage = {
    getObject: jest.fn().mockResolvedValue({ body, contentLength: body.length }),
    copyObject: jest.fn().mockResolvedValue(undefined),
  } as unknown as StorageService;
  const scanQueue = { add: jest.fn().mockResolvedValue(undefined) } as unknown as Queue;
  const service = new ArtifactsService(prisma, audit, scanQueue, storage);
  return { prisma, audit, storage, scanQueue, service };
}

describe('EA artifact deduplication boundary', () => {
  it('rejects an identical artifact already owned by the same user', async () => {
    const body = buildSyntheticEx5();
    const { prisma, storage, scanQueue, service } = ex5Harness(body, 'user-1', true);

    await expect(service.verifyEx5('user-1', 'artifact-1')).rejects.toThrow(
      'A file with the same content already exists',
    );
    expect(storage.copyObject).not.toHaveBeenCalled();
    expect(scanQueue.add).not.toHaveBeenCalled();
    expect(prisma.eaArtifact.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'REJECTED' }) }),
    );
  });

  it('scopes the duplicate lookup to the requesting user', async () => {
    const body = buildSyntheticEx5();
    const { prisma, service } = ex5Harness(body, 'user-1');

    await service.verifyEx5('user-1', 'artifact-1');

    expect(prisma.eaArtifact.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1' }),
      }),
    );
  });

  it('admits identical content when the prior artifact belongs to a different user', async () => {
    const body = buildSyntheticEx5();
    const { storage, scanQueue, service } = ex5Harness(body, 'user-1');

    const result = await service.verifyEx5('user-1', 'artifact-1');

    expect(result.status).toBe('SCANNING');
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(storage.copyObject).toHaveBeenCalled();
    expect(scanQueue.add).toHaveBeenCalled();
    expect((scanQueue.add as jest.Mock).mock.calls[0][0]).toBe('scan');
  });
});

describe('EA scan delivery', () => {
  it('records the scan request before anything is published', async () => {
    const body = buildSyntheticEx5();
    const { prisma, scanQueue, service } = ex5Harness(body, 'user-1');

    await service.verifyEx5('user-1', 'artifact-1');

    expect(prisma.outboxMessage.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        aggregateType: 'EA_VERSION',
        aggregateId: 'version-1',
        eventType: 'EA_VERSION_SCAN_REQUESTED',
        queueName: 'ruach-ea-scan',
        jobName: 'scan',
        jobId: 'scan-version-1',
        payload: {
          eaVersionId: 'version-1',
          storageKey: expect.stringMatching(/^users\/user-1\//u),
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
        },
      }),
    });
    const [recorded] = (prisma.outboxMessage.create as jest.Mock).mock.invocationCallOrder;
    const [published] = (scanQueue.add as jest.Mock).mock.invocationCallOrder;
    expect(recorded ?? Number.MAX_SAFE_INTEGER).toBeLessThan(published ?? 0);
    expect(prisma.outboxMessage.updateMany).toHaveBeenCalledWith({
      where: { id: 'outbox-1', status: { in: ['PENDING', 'PUBLISHING'] } },
      data: expect.objectContaining({ status: 'PUBLISHED' }),
    });
  });

  it('keeps the upload verified when the queue is unreachable, leaving the record for the relay', async () => {
    const body = buildSyntheticEx5();
    const { prisma, audit, scanQueue, service } = ex5Harness(body, 'user-1');
    (scanQueue.add as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('queue connection refused'), { code: 'ECONNREFUSED' }),
    );

    const result = await service.verifyEx5('user-1', 'artifact-1');

    expect(result.status).toBe('SCANNING');
    expect(prisma.outboxMessage.updateMany).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'EA_ARTIFACT_UPLOADED', outcome: 'SUCCEEDED' }),
    );
  });
});

describe('EA artifact content admission', () => {
  it('rejects a DLL-importing artifact before it reaches malware scanning', async () => {
    const body = buildSyntheticEx5WithModuleReference('kernel32.dll');
    const { prisma, audit, storage, scanQueue, service } = ex5Harness(body, 'user-1');

    await expect(service.verifyEx5('user-1', 'artifact-1')).rejects.toThrow(
      'EAs that import DLLs are not accepted',
    );

    expect(prisma.eaArtifact.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          rejectReason: 'EAs that import DLLs are not accepted',
        }),
      }),
    );
    expect(storage.copyObject).not.toHaveBeenCalled();
    expect(scanQueue.add).not.toHaveBeenCalled();
    expect(prisma.eaVersion.create).not.toHaveBeenCalled();
    expect(audit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EA_ARTIFACT_VALIDATION_REJECTED',
        outcome: 'REJECTED',
        reasonCode: 'CONTENT_REJECTED',
        targetOwnerUserId: 'user-1',
      }),
    );
  });

  it('rejects filler bytes that carry no compiled structure', async () => {
    const { scanQueue, service } = ex5Harness(Buffer.alloc(2_048, 0xeb), 'user-1');

    await expect(service.verifyEx5('user-1', 'artifact-1')).rejects.toThrow(
      'File is not a compiled MetaTrader 5 program',
    );
    expect(scanQueue.add).not.toHaveBeenCalled();
  });

  it('audits a rejection without recording artifact content', async () => {
    const body = buildSyntheticEx5WithModuleReference('kernel32.dll');
    const { audit, service } = ex5Harness(body, 'user-1');

    await expect(service.verifyEx5('user-1', 'artifact-1')).rejects.toThrow();

    const auditedCalls = JSON.stringify((audit.append as jest.Mock).mock.calls);
    expect(auditedCalls).not.toContain(body.toString('base64'));
    expect(auditedCalls).not.toContain('kernel32');
  });
});
