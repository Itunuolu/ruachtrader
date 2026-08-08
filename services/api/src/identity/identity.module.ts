import { Module } from '@nestjs/common';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { VerificationEmailSender } from './verification-email.sender.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule],
  controllers: [IdentityController],
  providers: [IdentityService, VerificationEmailSender],
  exports: [IdentityService],
})
export class IdentityModule {}
