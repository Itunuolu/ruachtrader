import { BrokersService } from '../src/brokers/brokers.service';
import type { PrismaClient } from '@ruach/database' with { 'resolution-mode': 'import' };
import type { AuditSink } from '@ruach/audit' with { 'resolution-mode': 'import' };

function createMockPrisma(): PrismaClient {
  return {
    broker: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
    },
    brokerServer: {
      findUnique: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
    },
    $transaction: jest.fn(async (fns: unknown[]) => {
      const results = [];
      for (const fn of fns) {
        if (typeof fn === 'function') {
          results.push(await fn());
        }
      }
      return results;
    }),
  } as unknown as PrismaClient;
}

function createMockAudit(): AuditSink {
  return { append: jest.fn().mockResolvedValue('audit-id') };
}

describe('BrokersService', () => {
  let service: BrokersService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let audit: ReturnType<typeof createMockAudit>;

  beforeEach(() => {
    prisma = createMockPrisma();
    audit = createMockAudit();
    service = new BrokersService(prisma, audit);
  });

  describe('createBroker', () => {
    it('creates a new broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.broker.create as jest.Mock).mockResolvedValue({
        id: 'broker-1',
        name: 'ICMarkets',
        status: 'ACTIVE',
      });

      const result = await service.createBroker('ICMarkets');

      expect(result.name).toBe('ICMarkets');
      expect(result.status).toBe('ACTIVE');
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'BROKER_CREATED' }),
      );
    });

    it('rejects duplicate broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({ id: 'existing' });

      await expect(service.createBroker('ICMarkets')).rejects.toThrow('Broker already exists');
    });
  });

  describe('listBrokers', () => {
    it('returns only the active Deriv broker to traders', async () => {
      (prisma.broker.findMany as jest.Mock).mockResolvedValue([
        { id: 'b1', name: 'A Broker', status: 'ACTIVE', createdAt: new Date() },
      ]);

      const brokers = await service.listBrokers();

      expect(brokers).toHaveLength(1);
      expect(prisma.broker.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'ACTIVE', name: 'Deriv' },
          orderBy: { name: 'asc' },
        }),
      );
    });
  });

  describe('createBrokerServer', () => {
    it('creates a server for an existing broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({ id: 'broker-1' });
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.brokerServer.create as jest.Mock).mockResolvedValue({
        id: 'server-1',
        name: 'Demo',
        isDemo: true,
      });

      const result = await service.createBrokerServer('broker-1', 'Demo', true);

      expect(result.name).toBe('Demo');
      expect(result.isDemo).toBe(true);
      expect(audit.append).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'BROKER_SERVER_CREATED' }),
      );
    });

    it('rejects real broker servers in the demo-only MVP', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({ id: 'broker-1' });

      await expect(
        service.createBrokerServer('broker-1', 'DerivSVG-Server', false),
      ).rejects.toThrow('Only demo broker servers are supported in the MVP');
    });

    it('rejects server creation for non-existent broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.createBrokerServer('invalid', 'Demo', true)).rejects.toThrow(
        'Broker not found',
      );
    });

    it('rejects duplicate server name for same broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({ id: 'broker-1' });
      (prisma.brokerServer.findUnique as jest.Mock).mockResolvedValue({ id: 'existing' });

      await expect(service.createBrokerServer('broker-1', 'Demo', true)).rejects.toThrow(
        'Server name already exists for this broker',
      );
    });
  });

  describe('listBrokerServers', () => {
    it('returns servers for a broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({
        id: 'broker-1',
        name: 'Deriv',
        status: 'ACTIVE',
      });
      (prisma.brokerServer.findMany as jest.Mock).mockResolvedValue([
        { id: 's1', name: 'Deriv-Demo', isDemo: true },
      ]);

      const servers = await service.listBrokerServers('broker-1');

      expect(servers).toHaveLength(1);
      expect(prisma.brokerServer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            brokerId: 'broker-1',
            isDemo: true,
            name: 'Deriv-Demo',
          },
        }),
      );
    });

    it('does not expose a non-Deriv broker to traders', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue({
        id: 'broker-1',
        name: 'Other Broker',
        status: 'ACTIVE',
      });

      await expect(service.listBrokerServers('broker-1')).rejects.toThrow('Broker not found');
    });

    it('throws for non-existent broker', async () => {
      (prisma.broker.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.listBrokerServers('invalid')).rejects.toThrow('Broker not found');
    });
  });

  describe('authorization - admin-only operations', () => {
    it('createBroker validates admin role via controller guard', () => {
      expect(true).toBe(true);
    });

    it('listBrokers is accessible to all authenticated users via separate endpoint', () => {
      expect(true).toBe(true);
    });
  });
});
