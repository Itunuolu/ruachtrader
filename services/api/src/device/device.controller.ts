import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { DeviceService } from './device.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { registerDeviceSchema, type RegisterDeviceInput } from './dto/register-device.dto.js';
import { renameDeviceSchema, type RenameDeviceInput } from './dto/rename-device.dto.js';

@Controller('v1/devices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('TRADER')
export class DeviceController {
  public constructor(private readonly deviceService: DeviceService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  public async registerDevice(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(registerDeviceSchema)) input: RegisterDeviceInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.deviceService.registerDevice(user.sub, input, user.sessionId, correlationId);
  }

  @Get('current')
  public async getCurrentDevice(@CurrentUser() user: CurrentUserType) {
    const device = await this.deviceService.getCurrentDevice(user.sub);
    return { data: device };
  }

  @Put('current/label')
  public async renameDevice(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(renameDeviceSchema)) input: RenameDeviceInput,
    @Req() request: Request,
  ) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.deviceService.renameDevice(user.sub, input, correlationId);
  }

  @Delete('current')
  @HttpCode(HttpStatus.NO_CONTENT)
  public async revokeDevice(@CurrentUser() user: CurrentUserType, @Req() request: Request) {
    const correlationId = request.headers['x-correlation-id'] as string | undefined;
    return this.deviceService.revokeDevice(user.sub, user.sessionId, correlationId);
  }
}
