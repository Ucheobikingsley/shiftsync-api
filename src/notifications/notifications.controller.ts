import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  list(
    @CurrentUser() user: JwtPayload,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
  ) {
    const limit = limitRaw ? Number(limitRaw) : 50;
    const offset = offsetRaw ? Number(offsetRaw) : 0;
    return this.notifications.listForUser(user.sub, limit, offset);
  }

  @Get('preferences')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  preferences(@CurrentUser() user: JwtPayload) {
    return this.notifications.getPreferencesForUser(user.sub);
  }

  @Patch('preferences')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  updatePreferences(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.notifications.updatePreferences(user.sub, {
      deliveryChannel: dto.deliveryChannel,
      disabledTypes: dto.disabledTypes,
    });
  }

  @Get('unread-count')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  unreadCount(@CurrentUser() user: JwtPayload) {
    return this.notifications
      .unreadCount(user.sub)
      .then((count) => ({ count }));
  }

  @Patch('read-all')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  markAllRead(@CurrentUser() user: JwtPayload) {
    return this.notifications.markAllRead(user.sub).then(() => ({ ok: true }));
  }

  @Patch(':id/read')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  markRead(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.notifications.markRead(user.sub, id).then(() => ({ ok: true }));
  }
}
