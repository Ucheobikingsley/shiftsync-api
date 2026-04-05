import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { ShiftAuditQueryDto } from '../audit/dto/audit-query.dto';
import { LocationsService } from '../locations/locations.service';
import { AssignShiftDto } from './dto/assign-shift.dto';
import { CreateShiftDto } from './dto/create-shift.dto';
import { PublishWeekDto } from './dto/publish-week.dto';
import { UpdateShiftDto } from './dto/update-shift.dto';
import { FairnessService } from './scheduling/fairness.service';
import { SuggestionService } from './scheduling/suggestion.service';
import { ShiftsService } from './shifts.service';

@Controller('shifts')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ShiftsController {
  constructor(
    private readonly shifts: ShiftsService,
    private readonly suggestions: SuggestionService,
    private readonly fairnessService: FairnessService,
    private readonly locations: LocationsService,
  ) {}

  @Post()
  @Roles(Role.ADMIN, Role.MANAGER)
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateShiftDto) {
    return this.shifts.create(dto, user);
  }

  @Get()
  @Roles(Role.ADMIN, Role.MANAGER, Role.STAFF)
  list(
    @CurrentUser() user: JwtPayload,
    @Query('locationId') locationId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.shifts.list(user, { locationId, from, to });
  }

  @Get('compliance-dashboard')
  @Roles(Role.ADMIN, Role.MANAGER)
  async complianceDashboard(
    @CurrentUser() user: JwtPayload,
    @Query('weekAnchorUtc') weekAnchorUtc?: string,
  ) {
    const anchor = weekAnchorUtc ? new Date(weekAnchorUtc) : new Date();
    return this.fairnessService.complianceDashboard(user, anchor);
  }

  @Get('fairness')
  @Roles(Role.ADMIN, Role.MANAGER)
  async weeklyFairness(
    @CurrentUser() user: JwtPayload,
    @Query('locationId') locationId: string,
    @Query('weekAnchorUtc') weekAnchorUtc: string,
  ) {
    await this.locations.assertCanAccessLocation(user, locationId);
    return this.fairnessService.weeklyLoadForLocation(
      locationId,
      new Date(weekAnchorUtc),
    );
  }

  @Post('publish-week')
  @Roles(Role.ADMIN, Role.MANAGER)
  publishWeek(@CurrentUser() user: JwtPayload, @Body() dto: PublishWeekDto) {
    return this.shifts.publishWeek(user, dto);
  }

  @Post('unpublish-week')
  @Roles(Role.ADMIN, Role.MANAGER)
  unpublishWeek(@CurrentUser() user: JwtPayload, @Body() dto: PublishWeekDto) {
    return this.shifts.unpublishWeek(user, dto);
  }

  @Get(':id/audit-history')
  @Roles(Role.ADMIN, Role.MANAGER)
  shiftAuditHistory(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Query() query: ShiftAuditQueryDto,
  ) {
    return this.shifts.getShiftAuditHistory(user, id, {
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Get(':id/suggestions')
  @Roles(Role.ADMIN, Role.MANAGER)
  async shiftSuggestions(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    await this.shifts.getOne(user, id);
    return this.suggestions.suggestForShift(id);
  }

  @Get(':id/assignment-preview')
  @Roles(Role.ADMIN, Role.MANAGER)
  assignmentPreview(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Query('userId') userId: string,
  ) {
    return this.shifts.previewAssignment(user, id, userId);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.MANAGER, Role.STAFF)
  getOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.shifts.getOne(user, id);
  }

  @Patch(':id')
  @Roles(Role.ADMIN, Role.MANAGER)
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateShiftDto,
  ) {
    return this.shifts.update(user, id, dto);
  }

  @Post(':id/assign')
  @Roles(Role.ADMIN, Role.MANAGER)
  assign(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AssignShiftDto,
  ) {
    return this.shifts.assign(user, id, dto);
  }

  @Delete(':id/assign/:userId')
  @Roles(Role.ADMIN, Role.MANAGER)
  unassign(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.shifts.unassign(user, id, userId);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.MANAGER)
  remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.shifts.remove(user, id);
  }
}
