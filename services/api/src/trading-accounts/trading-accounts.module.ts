import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { TradingAccountsController } from './trading-accounts.controller.js';
import { CredentialAccessController } from './credential-access.controller.js';
import { TradingAccountsService } from './trading-accounts.service.js';
import { CredentialAccessService } from './credential-access.service.js';
import { DemoVerificationService } from './demo-verification.service.js';
import { DemoVerifierController } from './demo-verifier.controller.js';
import { DemoVerifierGuard } from './demo-verifier.guard.js';

@Module({
  imports: [AuthModule],
  controllers: [TradingAccountsController, CredentialAccessController, DemoVerifierController],
  providers: [
    TradingAccountsService,
    CredentialAccessService,
    DemoVerificationService,
    DemoVerifierGuard,
  ],
  exports: [TradingAccountsService, CredentialAccessService, DemoVerificationService],
})
export class TradingAccountsModule {}
