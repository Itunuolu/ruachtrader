import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  chartAnalysisIdSchema,
  createChartUploadSchema,
  type CreateChartUploadInput,
} from './dto/chart-analysis.dto.js';
import { ChartAnalysisService } from './chart-analysis.service.js';

@Controller('v1/chart-analyses')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TRADER')
export class ChartAnalysisController {
  public constructor(private readonly chartAnalysisService: ChartAnalysisService) {}

  @Post('uploads')
  @HttpCode(HttpStatus.CREATED)
  public async createUpload(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(createChartUploadSchema)) input: CreateChartUploadInput,
    @Req() request: Request,
  ) {
    return this.chartAnalysisService.createUpload(
      user.sub,
      input,
      request.headers['x-correlation-id'] as string | undefined,
    );
  }

  @Post(':id/analyze')
  @HttpCode(HttpStatus.OK)
  public async analyze(
    @CurrentUser() user: CurrentUserType,
    @Param('id', new ZodValidationPipe(chartAnalysisIdSchema)) id: string,
    @Req() request: Request,
  ) {
    return this.chartAnalysisService.analyze(
      user.sub,
      id,
      request.headers['x-correlation-id'] as string | undefined,
    );
  }

  @Get()
  public async list(@CurrentUser() user: CurrentUserType) {
    return this.chartAnalysisService.list(user.sub);
  }

  @Get(':id')
  public async get(
    @CurrentUser() user: CurrentUserType,
    @Param('id', new ZodValidationPipe(chartAnalysisIdSchema)) id: string,
  ) {
    return this.chartAnalysisService.get(user.sub, id);
  }
}
