import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { IdentityService } from './identity.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { registerSchema, type RegisterInput } from './dto/register.dto.js';
import { loginSchema, type LoginInput } from './dto/login.dto.js';
import { refreshSchema, type RefreshInput } from './dto/refresh.dto.js';
import {
  requestPasswordResetSchema,
  completePasswordResetSchema,
  type RequestPasswordResetInput,
  type CompletePasswordResetInput,
} from './dto/password-reset.dto.js';
import { verifyEmailSchema, type VerifyEmailInput } from './dto/verify-email.dto.js';
import { updateProfileSchema, type UpdateProfileInput } from './dto/update-profile.dto.js';
import { changePasswordSchema, type ChangePasswordInput } from './dto/change-password.dto.js';
import { deviceWorkspaceSchema, type DeviceWorkspaceInput } from './dto/device-workspace.dto.js';

@Controller('v1/auth')
export class IdentityController {
  public constructor(private readonly identityService: IdentityService) {}

  @Post('device-workspaces')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async bootstrapDeviceWorkspace(
    @Body(new ZodValidationPipe(deviceWorkspaceSchema)) input: DeviceWorkspaceInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    const ipPrefixOrHash = this.extractIpPrefix(request);
    const userAgentHash = request.headers['user-agent']?.substring(0, 200);
    return this.identityService.bootstrapDeviceWorkspace(
      input,
      ipPrefixOrHash,
      userAgentHash,
      correlationId,
    );
  }

  @Post('registrations')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(ThrottlerGuard)
  public async register(
    @Body(new ZodValidationPipe(registerSchema)) input: RegisterInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.register(input, correlationId);
  }

  @Post('email-verifications')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) input: VerifyEmailInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.verifyEmail(input, correlationId);
  }

  @Post('email-verifications/resend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  public async resendVerification(@CurrentUser() user: CurrentUserType, @Req() request: Request) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.resendVerificationEmail(user.sub, correlationId);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async login(
    @Body(new ZodValidationPipe(loginSchema)) input: LoginInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    const ipPrefixOrHash = this.extractIpPrefix(request);
    const userAgentHash = request.headers['user-agent']?.substring(0, 200);
    return this.identityService.login(input, ipPrefixOrHash, userAgentHash, correlationId);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async refresh(
    @Body(new ZodValidationPipe(refreshSchema)) input: RefreshInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    const ipPrefixOrHash = this.extractIpPrefix(request);
    return this.identityService.refresh(input, ipPrefixOrHash, correlationId);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  public async getProfile(@CurrentUser() user: CurrentUserType) {
    return this.identityService.getProfile(user.sub);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  public async updateProfile(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(updateProfileSchema)) input: UpdateProfileInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.updateProfile(user.sub, input, correlationId);
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  public async changePassword(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(changePasswordSchema)) input: ChangePasswordInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.changePassword(user.sub, input, correlationId);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  public async logout(@CurrentUser() user: CurrentUserType, @Req() request: Request) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.logout(user.sub, user.sessionId, correlationId);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  public async logoutAll(@CurrentUser() user: CurrentUserType, @Req() request: Request) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.logoutAll(user.sub, correlationId);
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  public async listSessions(@CurrentUser() user: CurrentUserType) {
    return this.identityService.listSessions(user.sub);
  }

  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  public async revokeSession(
    @CurrentUser() user: CurrentUserType,
    @Param('sessionId') sessionId: string,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.revokeSession(user.sub, sessionId, correlationId);
  }

  @Post('password-reset-requests')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async requestPasswordReset(
    @Body(new ZodValidationPipe(requestPasswordResetSchema))
    input: RequestPasswordResetInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.requestPasswordReset(input, correlationId);
  }

  @Post('password-resets')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  public async completePasswordReset(
    @Body(new ZodValidationPipe(completePasswordResetSchema))
    input: CompletePasswordResetInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.identityService.completePasswordReset(input, correlationId);
  }

  private extractIpPrefix(request: Request): string | undefined {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0]?.trim()?.split('.').slice(0, 2).join('.') ?? undefined;
    }
    return request.socket.remoteAddress?.split('.').slice(0, 2).join('.') ?? undefined;
  }
}
