import { Module } from '@nestjs/common';
import { TerminalController } from './terminal.controller.js';
import { TerminalService } from './terminal.service.js';
import { StorageService } from '../artifacts/storage.service.js';
import { TradingAccountsModule } from '../trading-accounts/trading-accounts.module.js';

@Module({
  imports: [TradingAccountsModule],
  controllers: [TerminalController],
  providers: [TerminalService, StorageService],
  exports: [TerminalService],
})
export class TerminalModule {}
