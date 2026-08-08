import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { CorrelationIdMiddleware } from './correlation-id.middleware';
import { HealthController } from './health.controller';
import { IdentityModule } from './identity/identity.module.js';
import { DeviceModule } from './device/device.module.js';
import { BrokersModule } from './brokers/brokers.module.js';
import { TradingAccountsModule } from './trading-accounts/trading-accounts.module.js';
import { ArtifactsModule } from './artifacts/artifacts.module.js';
import { RiskModule } from './risk/risk.module.js';
import { InfrastructureModule } from './common/infrastructure.module.js';

import { NotificationsModule } from './notifications/notifications.module.js';
import { DeploymentsModule } from './deployments/deployments.module.js';
import { TerminalModule } from './terminal/terminal.module.js';
import { ChartAnalysisModule } from './chart-analysis/chart-analysis.module.js';

@Module({
  imports: [
    InfrastructureModule,
    ThrottlerModule.forRoot([
      {
        ttl: 900000,
        limit: 300,
      },
    ]),
    IdentityModule,
    DeviceModule,
    BrokersModule,
    TradingAccountsModule,
    ArtifactsModule,
    RiskModule,
    NotificationsModule,
    DeploymentsModule,
    TerminalModule,
    ChartAnalysisModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  public configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
