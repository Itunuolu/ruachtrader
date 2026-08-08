import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
  Headers,
} from '@nestjs/common';
import type { Request } from 'express';
import { TradingAccountsService } from './trading-accounts.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { createAccountSchema, type CreateAccountInput } from './dto/create-account.dto.js';
import {
  replaceCredentialsSchema,
  type ReplaceCredentialsInput,
} from './dto/replace-credentials.dto.js';
import {
  createDemoVerificationSchema,
  type CreateDemoVerificationInput,
} from './dto/demo-verification.dto.js';
import { DemoVerificationService } from './demo-verification.service.js';

@Controller('v1/trading-accounts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TRADER')
export class TradingAccountsController {
  public constructor(
    private readonly tradingAccountsService: TradingAccountsService,
    private readonly demoVerificationService: DemoVerificationService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  public async createAccount(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(createAccountSchema)) input: CreateAccountInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.tradingAccountsService.createAccount(user.sub, input, correlationId);
  }

  @Get()
  public async listAccounts(@CurrentUser() user: CurrentUserType) {
    return this.tradingAccountsService.listAccounts(user.sub);
  }

  @Get(':id')
  public async getAccount(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    return this.tradingAccountsService.getAccount(user.sub, id);
  }

  @Put(':id/credentials')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async replaceCredentials(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(replaceCredentialsSchema)) input: ReplaceCredentialsInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    await this.tradingAccountsService.replaceCredentials(user.sub, id, input, correlationId);
  }

  @Post(':id/verification-commands')
  @HttpCode(HttpStatus.ACCEPTED)
  public async requestDemoVerification(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createDemoVerificationSchema))
    input: CreateDemoVerificationInput,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.demoVerificationService.createChallenge(
      user.sub,
      id,
      input,
      idempotencyKey,
      correlationId,
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async removeAccount(
    @CurrentUser() user: CurrentUserType,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    await this.tradingAccountsService.removeAccount(user.sub, id, correlationId);
  }
}
