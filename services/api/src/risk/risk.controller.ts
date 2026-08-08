import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
  Headers,
} from '@nestjs/common';
import type { Request } from 'express';
import { RiskService } from './risk.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  createPolicySchema,
  updatePolicySchema,
  type CreatePolicyInput,
  type UpdatePolicyInput,
} from './dto/risk.dto.js';

@Controller('v1/risk')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RiskController {
  public constructor(private readonly riskService: RiskService) {}

  @Post('policies')
  @Roles('TRADER')
  @HttpCode(HttpStatus.CREATED)
  public async createPolicy(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(createPolicySchema)) input: CreatePolicyInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.riskService.createPolicy(user.sub, input, correlationId);
  }

  @Get('policies/:id')
  @Roles('TRADER')
  public async getPolicy(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.riskService.getPolicy(user.sub, id);
  }

  @Get('policies/by-deployment/:deploymentId')
  @Roles('TRADER')
  public async getPolicyByDeployment(
    @CurrentUser() user: CurrentUserType,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.riskService.getPolicyByDeployment(user.sub, deploymentId);
  }

  @Patch('policies/:id')
  @Roles('TRADER')
  public async updatePolicy(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePolicySchema)) input: UpdatePolicyInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.riskService.updatePolicy(user.sub, id, input, correlationId);
  }

  @Post('policies/:id/pause')
  @Roles('TRADER', 'PLATFORM_ADMIN')
  @HttpCode(HttpStatus.OK)
  public async pausePolicy(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.riskService.pausePolicy(user.sub, id, correlationId, user.role);
  }

  @Post('policies/:id/resume')
  @Roles('TRADER', 'PLATFORM_ADMIN')
  @HttpCode(HttpStatus.OK)
  public async resumePolicy(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.riskService.resumePolicy(user.sub, id, correlationId, user.role);
  }

  @Post('incidents/:id/acknowledge')
  @Roles('TRADER', 'PLATFORM_ADMIN')
  @HttpCode(HttpStatus.OK)
  public async acknowledgeIncident(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.riskService.acknowledgeIncident(user.sub, id, user.role);
  }

  @Post('incidents/:id/resolve')
  @Roles('TRADER', 'PLATFORM_ADMIN')
  @HttpCode(HttpStatus.ACCEPTED)
  public async resolveIncident(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.riskService.resolveIncident(user.sub, id, user.role, idempotencyKey, correlationId);
  }

  @Get('incidents')
  @Roles('PLATFORM_ADMIN')
  public async listActiveIncidents() {
    return this.riskService.listActiveIncidents();
  }

  @Get('incidents/by-deployment/:deploymentId')
  @Roles('TRADER')
  public async listDeploymentIncidents(
    @CurrentUser() user: CurrentUserType,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.riskService.listIncidents(user.sub, deploymentId);
  }

  @Get('evaluations/:policyId')
  @Roles('TRADER')
  public async getEvaluationHistory(
    @CurrentUser() user: CurrentUserType,
    @Param('policyId') policyId: string,
  ) {
    return this.riskService.getEvaluationHistory(user.sub, policyId);
  }
}
