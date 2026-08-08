import {
  Controller,
  Post,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { CredentialAccessService } from './credential-access.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { requestAccessSchema, type RequestAccessInput } from './dto/request-access.dto.js';

@Controller('v1/credential-access-grants')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TERMINAL_AGENT')
export class CredentialAccessController {
  public constructor(private readonly credentialAccessService: CredentialAccessService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  public async requestAccess(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(requestAccessSchema)) input: RequestAccessInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.credentialAccessService.requestAccess(
      user.sub,
      input.tradingAccountId,
      input.operationId,
      correlationId,
    );
  }

  @Post(':grantId/consume')
  @HttpCode(HttpStatus.OK)
  public async consumeGrant(
    @CurrentUser() user: CurrentUserType,
    @Param('grantId') grantId: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.credentialAccessService.consumeGrant(user.sub, grantId, correlationId);
  }

  @Post(':grantId/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async revokeGrant(
    @CurrentUser() user: CurrentUserType,
    @Param('grantId') grantId: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    await this.credentialAccessService.revokeGrant(user.sub, grantId, correlationId);
  }
}
