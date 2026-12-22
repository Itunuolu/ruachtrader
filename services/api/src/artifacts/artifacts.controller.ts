import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { ArtifactsService } from './artifacts.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { UploadIntentRateLimit } from '../common/rate-limits.js';
import {
  createArtifactSchema,
  createSettingsSchema,
  type CreateArtifactInput,
  type CreateSettingsInput,
} from './dto/artifact.dto.js';

@Controller('v1/artifacts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TRADER')
export class ArtifactsController {
  public constructor(private readonly artifactsService: ArtifactsService) {}

  @Post('uploads')
  @UploadIntentRateLimit()
  @HttpCode(HttpStatus.CREATED)
  public async createEx5Upload(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(createArtifactSchema)) input: CreateArtifactInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.artifactsService.createEx5Upload(user.sub, input, correlationId);
  }

  @Post(':id/settings')
  @UploadIntentRateLimit()
  @HttpCode(HttpStatus.CREATED)
  public async createSettingsUpload(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createSettingsSchema)) input: CreateSettingsInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.artifactsService.createSettingsUpload(user.sub, id, input, correlationId);
  }

  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  public async verifyEx5(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.artifactsService.verifyEx5(user.sub, id, correlationId);
  }

  @Post(':id/settings/verify')
  @HttpCode(HttpStatus.OK)
  public async verifySettings(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.artifactsService.verifySettings(user.sub, id, correlationId);
  }

  @Get()
  public async listArtifacts(@CurrentUser() user: CurrentUserType) {
    return this.artifactsService.listArtifacts(user.sub);
  }

  @Get(':id')
  public async getArtifact(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.artifactsService.getArtifact(user.sub, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async removeArtifact(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    await this.artifactsService.removeArtifact(user.sub, id, correlationId);
  }
}
