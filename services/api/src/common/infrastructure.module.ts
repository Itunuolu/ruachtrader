import { Module, Global } from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import type { AuditSink } from '@ruach/audit';
import type { EncryptionProvider } from '@ruach/encryption';
import { DI_TOKENS } from './di-tokens.js';
import { StorageService } from '../artifacts/storage.service.js';

const EA_SCAN_QUEUE_NAME = 'ruach-ea-scan';
const RISK_EVALUATION_QUEUE_NAME = 'ruach-risk-evaluation';
const CONTROL_QUEUE_NAME = 'ruach-foundation-control';

@Global()
@Module({
  providers: [
    {
      provide: DI_TOKENS.PRISMA_CLIENT,
      useFactory: async () => {
        const { getPrismaClient } = await import('@ruach/database');
        return getPrismaClient();
      },
    },
    {
      provide: DI_TOKENS.AUDIT_SINK,
      useFactory: async () => {
        const [prisma, { PrismaAuditSink }] = await Promise.all([
          import('@ruach/database'),
          import('@ruach/audit'),
        ]);
        const client = prisma.getPrismaClient();
        return new PrismaAuditSink(client) as unknown as AuditSink;
      },
    },
    {
      provide: DI_TOKENS.ENCRYPTION_PROVIDER,
      useFactory: async () => {
        const { MockEncryptionProvider } = await import('@ruach/encryption');
        return new MockEncryptionProvider() as unknown as EncryptionProvider;
      },
    },
    {
      provide: DI_TOKENS.EA_SCAN_QUEUE,
      useFactory: () => {
        const connection = new IORedis(process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379', {
          maxRetriesPerRequest: null,
        });
        return new Queue(EA_SCAN_QUEUE_NAME, { connection });
      },
    },
    {
      provide: DI_TOKENS.RISK_EVALUATION_QUEUE,
      useFactory: () => {
        const connection = new IORedis(process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379', {
          maxRetriesPerRequest: null,
        });
        return new Queue(RISK_EVALUATION_QUEUE_NAME, { connection });
      },
    },
    {
      provide: DI_TOKENS.CONTROL_QUEUE,
      useFactory: () => {
        const connection = new IORedis(process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379', {
          maxRetriesPerRequest: null,
        });
        return new Queue(CONTROL_QUEUE_NAME, { connection });
      },
    },
    {
      provide: DI_TOKENS.STORAGE_SERVICE,
      useClass: StorageService,
    },
  ],
  exports: [
    DI_TOKENS.PRISMA_CLIENT,
    DI_TOKENS.AUDIT_SINK,
    DI_TOKENS.ENCRYPTION_PROVIDER,
    DI_TOKENS.EA_SCAN_QUEUE,
    DI_TOKENS.RISK_EVALUATION_QUEUE,
    DI_TOKENS.CONTROL_QUEUE,
    DI_TOKENS.STORAGE_SERVICE,
  ],
})
export class InfrastructureModule {}
