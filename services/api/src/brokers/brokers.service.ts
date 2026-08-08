import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { PrismaClient, BrokerStatus } from '@ruach/database' with {
  'resolution-mode': 'import',
};
import type { AuditSink } from '@ruach/audit';
import { DI_TOKENS } from '../common/di-tokens.js';

@Injectable()
export class BrokersService {
  public constructor(
    @Inject(DI_TOKENS.PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(DI_TOKENS.AUDIT_SINK) private readonly auditSink: AuditSink,
  ) {}

  public async createBroker(name: string) {
    const existing = await this.prisma.broker.findUnique({ where: { name } });
    if (existing) {
      throw new ConflictException('Broker already exists');
    }

    const broker = await this.prisma.broker.create({
      data: { name, status: 'ACTIVE' as BrokerStatus },
    });

    await this.auditSink.append({
      action: 'BROKER_CREATED',
      actorType: 'USER',
      targetType: 'BROKER',
      targetId: broker.id,
      outcome: 'SUCCEEDED',
    });

    return broker;
  }

  public async listBrokers(includeInactive = false) {
    return this.prisma.broker.findMany({
      ...(includeInactive ? {} : { where: { status: 'ACTIVE' as BrokerStatus, name: 'Deriv' } }),
      orderBy: { name: 'asc' },
      select: { id: true, name: true, status: true, createdAt: true },
    });
  }

  public async createBrokerServer(brokerId: string, name: string, isDemo: boolean) {
    const broker = await this.prisma.broker.findUnique({ where: { id: brokerId } });
    if (!broker) {
      throw new NotFoundException('Broker not found');
    }
    if (!isDemo) {
      throw new ForbiddenException('Only demo broker servers are supported in the MVP');
    }

    const existing = await this.prisma.brokerServer.findUnique({
      where: { brokerId_name: { brokerId, name } },
    });
    if (existing) {
      throw new ConflictException('Server name already exists for this broker');
    }

    const server = await this.prisma.brokerServer.create({
      data: { brokerId, name, isDemo },
    });

    await this.auditSink.append({
      action: 'BROKER_SERVER_CREATED',
      actorType: 'USER',
      targetType: 'BROKER_SERVER',
      targetId: server.id,
      outcome: 'SUCCEEDED',
      metadataSafe: { brokerId, serverName: name },
    });

    return server;
  }

  public async listBrokerServers(brokerId: string, includeNonDemo = false) {
    const broker = await this.prisma.broker.findUnique({ where: { id: brokerId } });
    if (!broker) {
      throw new NotFoundException('Broker not found');
    }
    if (!includeNonDemo && broker.status !== ('ACTIVE' as BrokerStatus)) {
      throw new NotFoundException('Broker not found');
    }
    if (!includeNonDemo && broker.name !== 'Deriv') {
      throw new NotFoundException('Broker not found');
    }

    return this.prisma.brokerServer.findMany({
      where: {
        brokerId,
        ...(includeNonDemo ? {} : { isDemo: true, name: 'Deriv-Demo' }),
      },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, isDemo: true },
    });
  }
}
