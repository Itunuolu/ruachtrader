import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BrokersService } from './brokers.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { createBrokerSchema, type CreateBrokerInput } from './dto/create-broker.dto.js';
import {
  createBrokerServerSchema,
  type CreateBrokerServerInput,
} from './dto/create-broker-server.dto.js';

@Controller('v1')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BrokersController {
  public constructor(private readonly brokersService: BrokersService) {}

  @Post('admin/brokers')
  @Roles('PLATFORM_ADMIN')
  @HttpCode(HttpStatus.CREATED)
  public async createBroker(
    @Body(new ZodValidationPipe(createBrokerSchema)) input: CreateBrokerInput,
  ) {
    return this.brokersService.createBroker(input.name);
  }

  @Get('admin/brokers')
  @Roles('PLATFORM_ADMIN')
  public async listBrokersAdmin() {
    return this.brokersService.listBrokers(true);
  }

  @Post('admin/brokers/:brokerId/servers')
  @Roles('PLATFORM_ADMIN')
  @HttpCode(HttpStatus.CREATED)
  public async createBrokerServer(
    @Param('brokerId') brokerId: string,
    @Body(new ZodValidationPipe(createBrokerServerSchema)) input: CreateBrokerServerInput,
  ) {
    return this.brokersService.createBrokerServer(brokerId, input.name, input.isDemo);
  }

  @Get('admin/brokers/:brokerId/servers')
  @Roles('PLATFORM_ADMIN')
  public async listBrokerServersAdmin(@Param('brokerId') brokerId: string) {
    return this.brokersService.listBrokerServers(brokerId, true);
  }

  @Get('brokers')
  public async listBrokers() {
    return this.brokersService.listBrokers();
  }

  @Get('brokers/:brokerId/servers')
  public async listBrokerServers(@Param('brokerId') brokerId: string) {
    return this.brokersService.listBrokerServers(brokerId);
  }
}
