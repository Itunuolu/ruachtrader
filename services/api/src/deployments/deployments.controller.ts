import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Headers,
} from '@nestjs/common';
import { DeploymentsService } from './deployments.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CommandRateLimit, SafetyControlRateLimit } from '../common/rate-limits.js';
import { createDeploymentSchema, type CreateDeploymentInput } from './dto/create-deployment.dto.js';
import { admitCommandSchema, type AdmitCommandInput } from './dto/admit-command.dto.js';
import {
  updateRiskPolicySchema,
  createRiskPolicySchema,
  type UpdateRiskPolicyInput,
  type CreateRiskPolicyInput,
} from './dto/risk-policy.dto.js';

@Controller('v1/deployments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TRADER')
export class DeploymentsController {
  public constructor(private readonly deploymentsService: DeploymentsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  public async create(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(createDeploymentSchema)) input: CreateDeploymentInput,
  ) {
    return this.deploymentsService.create(user.sub, input);
  }

  @Get()
  public async list(@CurrentUser() user: CurrentUserType) {
    return this.deploymentsService.findByUser(user.sub);
  }

  @Get(':id')
  public async get(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.findById(user.sub, id);
  }

  @Post(':id/commands')
  @CommandRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async admitCommand(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(admitCommandSchema)) input: AdmitCommandInput,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.admitCommand(user.sub, id, input, idempotencyKey);
  }

  @Get(':id/commands')
  public async getCommands(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getCommands(user.sub, id);
  }

  @Get(':id/commands/:commandId')
  public async getCommand(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Param('commandId') commandId: string,
  ) {
    return this.deploymentsService.getCommand(user.sub, id, commandId);
  }

  @Get(':id/events')
  public async getEvents(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getEvents(user.sub, id);
  }

  // Each per-action route admits its command through the same path as
  // POST :id/commands, honours the same optional Idempotency-Key, and answers
  // 202 with the admitted command or the refusal that stopped admission.
  @Post(':id/start')
  @CommandRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async start(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.start(user.sub, id, idempotencyKey);
  }

  @Post(':id/stop')
  @SafetyControlRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async stop(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.stop(user.sub, id, idempotencyKey);
  }

  @Post(':id/terminate')
  @SafetyControlRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async terminate(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.terminate(user.sub, id, idempotencyKey);
  }

  @Get(':id/positions')
  public async getPositions(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.deploymentsService.getPositions(user.sub, id, limit ? Number(limit) : 50);
  }

  @Get(':id/positions/latest')
  public async getLatestPositions(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getLatestPositions(user.sub, id);
  }

  @Get(':id/snapshots/account')
  public async getAccountSnapshots(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.deploymentsService.getAccountSnapshots(user.sub, id, limit ? Number(limit) : 20);
  }

  @Get(':id/snapshots/account/latest')
  public async getLatestAccountSnapshot(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
  ) {
    return this.deploymentsService.getLatestAccountSnapshot(user.sub, id);
  }

  @Get(':id/snapshots/orders')
  public async getOrderSnapshots(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.deploymentsService.getOrderSnapshots(user.sub, id, limit ? Number(limit) : 50);
  }

  @Get(':id/snapshots/orders/latest')
  public async getLatestOrders(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getLatestOrders(user.sub, id);
  }

  @Get(':id/snapshots/deals')
  public async getDealSnapshots(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.deploymentsService.getDealSnapshots(user.sub, id, limit ? Number(limit) : 50);
  }

  @Get(':id/snapshots/deals/latest')
  public async getLatestDeals(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getLatestDeals(user.sub, id);
  }

  @Get(':id/orders')
  public async getOrders(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getOrders(user.sub, id);
  }

  @Get(':id/trade-history')
  public async getTradeHistory(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getTradeHistory(user.sub, id);
  }

  @Get(':id/risk-incidents')
  public async getRiskIncidents(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Query('limit') limit?: string,
  ) {
    return this.deploymentsService.getRiskIncidents(user.sub, id, limit ? Number(limit) : 50);
  }

  @Get(':id/risk-incidents/:incidentId')
  public async getRiskIncident(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Param('incidentId') incidentId: string,
  ) {
    return this.deploymentsService.getRiskIncident(user.sub, id, incidentId);
  }

  @Get(':id/risk-policy')
  public async getRiskPolicy(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getRiskPolicy(user.sub, id);
  }

  @Post(':id/risk-policy')
  @HttpCode(HttpStatus.CREATED)
  public async createRiskPolicy(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createRiskPolicySchema)) input: CreateRiskPolicyInput,
  ) {
    return this.deploymentsService.createRiskPolicy(user.sub, id, input);
  }

  @Post(':id/risk-policy/update')
  @HttpCode(HttpStatus.OK)
  public async updateRiskPolicy(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRiskPolicySchema)) input: UpdateRiskPolicyInput,
  ) {
    return this.deploymentsService.updateRiskPolicy(user.sub, id, input);
  }

  @Get(':id/logs')
  public async getLogs(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getLogs(user.sub, id);
  }

  @Get(':id/state')
  public async getState(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.deploymentsService.getDeploymentState(user.sub, id);
  }

  @Post(':id/restart-terminal')
  @CommandRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async restartTerminal(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.restartTerminal(user.sub, id, idempotencyKey);
  }

  @Post(':id/disable-automated-trading')
  @SafetyControlRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async disableAutomatedTrading(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.disableAutomatedTrading(user.sub, id, idempotencyKey);
  }

  @Post(':id/positions/:positionId/close')
  @SafetyControlRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async closePosition(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Param('positionId') positionId: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.closePosition(user.sub, id, positionId, idempotencyKey);
  }

  @Post(':id/positions/close-all')
  @SafetyControlRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  public async closeAllPositions(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Headers('Idempotency-Key') idempotencyKey?: string,
  ) {
    return this.deploymentsService.closeAllPositions(user.sub, id, idempotencyKey);
  }
}
