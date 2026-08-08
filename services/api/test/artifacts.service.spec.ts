import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };
import type { Queue } from 'bullmq';
import { ArtifactsService } from '../src/artifacts/artifacts.service';
import type { StorageService } from '../src/artifacts/storage.service';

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
