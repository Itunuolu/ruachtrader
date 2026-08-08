import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ArtifactsController } from './artifacts.controller.js';
import { ArtifactsService } from './artifacts.service.js';
import { StorageService } from './storage.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ArtifactsController],
  providers: [ArtifactsService, StorageService],
})
export class ArtifactsModule {}
