import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  CurrentUser,
  type CurrentUser as CurrentUserType,
} from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  updatePreferencesSchema,
  updateTypePreferenceSchema,
  listNotificationsQuerySchema,
  markReadSchema,
  type UpdatePreferencesInput,
  type UpdateTypePreferenceInput,
  type ListNotificationsQuery,
  type MarkReadInput,
} from './dto/notifications.dto.js';

@Controller('v1/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  public constructor(private readonly notificationsService: NotificationsService) {}

  @Get('preferences')
  @Roles('TRADER')
  public async getPreferences(@CurrentUser() user: CurrentUserType) {
    return this.notificationsService.getPreferences(user.sub);
  }

  @Patch('preferences')
  @Roles('TRADER')
  @HttpCode(HttpStatus.OK)
  public async updatePreferences(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(updatePreferencesSchema)) input: UpdatePreferencesInput,
  ) {
    return this.notificationsService.updatePreferences(user.sub, input);
  }

  @Post('preferences/types')
  @Roles('TRADER')
  @HttpCode(HttpStatus.CREATED)
  public async updateTypePreference(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(updateTypePreferenceSchema)) input: UpdateTypePreferenceInput,
  ) {
    return this.notificationsService.updateTypePreference(user.sub, input);
  }

  @Get()
  @Roles('TRADER')
  public async listNotifications(
    @CurrentUser() user: CurrentUserType,
    @Query(new ZodValidationPipe(listNotificationsQuerySchema)) query: ListNotificationsQuery,
  ) {
    return this.notificationsService.listNotifications(user.sub, query);
  }

  @Get('unread-count')
  @Roles('TRADER')
  public async getUnreadCount(@CurrentUser() user: CurrentUserType) {
    const count = await this.notificationsService.getUnreadCount(user.sub);
    return { unreadCount: count };
  }

  @Post('mark-read')
  @Roles('TRADER')
  @HttpCode(HttpStatus.OK)
  public async markRead(
    @CurrentUser() user: CurrentUserType,
    @Body(new ZodValidationPipe(markReadSchema)) input: MarkReadInput,
  ) {
    await this.notificationsService.markRead(user.sub, input);
    return { success: true };
  }

  @Post(':id/read')
  @Roles('TRADER')
  @HttpCode(HttpStatus.OK)
  public async markReadSingle(@CurrentUser() user: CurrentUserType, @Param('id') id: string) {
    await this.notificationsService.markReadSingle(user.sub, id);
    return { success: true };
  }
}
