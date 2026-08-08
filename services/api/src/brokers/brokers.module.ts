import { Module } from '@nestjs/common';
import { BrokersController } from './brokers.controller.js';
import { BrokersService } from './brokers.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [BrokersController],
  providers: [BrokersService],
  exports: [BrokersService],
})
export class BrokersModule {}
