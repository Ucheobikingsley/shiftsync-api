import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('admin/overview')
  @Roles(Role.ADMIN)
  overview(@Query('weekAnchorUtc') weekAnchorUtc?: string) {
    const anchor = weekAnchorUtc ? new Date(weekAnchorUtc) : new Date();
    return this.dashboard.adminOverview(anchor);
  }
}
