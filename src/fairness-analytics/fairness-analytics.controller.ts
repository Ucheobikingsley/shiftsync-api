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
import { FairnessReportQueryDto } from './dto/fairness-report-query.dto';
import { UpdateFairnessSettingsDto } from './dto/update-fairness-settings.dto';
import { FairnessAnalyticsService } from './fairness-analytics.service';

@Controller('fairness-analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FairnessAnalyticsController {
  constructor(private readonly analytics: FairnessAnalyticsService) {}

  @Get('report')
  @Roles(Role.ADMIN, Role.MANAGER)
  report(
    @CurrentUser() user: JwtPayload,
    @Query() query: FairnessReportQueryDto,
  ) {
    return this.analytics.report(user, query);
  }

  @Get('staff/:userId/breakdown')
  @Roles(Role.ADMIN, Role.MANAGER)
  staffBreakdown(
    @CurrentUser() user: JwtPayload,
    @Param('userId') userId: string,
    @Query() query: FairnessReportQueryDto,
  ) {
    return this.analytics.staffBreakdown(user, userId, query);
  }

  @Get('settings')
  @Roles(Role.ADMIN, Role.MANAGER)
  getSettings() {
    return this.analytics.getSettings();
  }

  @Patch('settings')
  @Roles(Role.ADMIN)
  updateSettings(@Body() dto: UpdateFairnessSettingsDto) {
    return this.analytics.updateSettings(dto);
  }
}
