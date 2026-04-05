import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { StaffUpdateSelfDto } from './dto/staff-update-self.dto';
import { UpdateStaffProfileDto } from './dto/update-staff-profile.dto';
import { UpdateStaffScheduleTargetsDto } from './dto/update-staff-schedule-targets.dto';
import { StaffProfilesService } from './staff-profiles.service';

@Controller('staff-profiles')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffProfilesController {
  constructor(private readonly staffProfiles: StaffProfilesService) {}

  /** All staff profiles for admin directory (user management UI). */
  @Get('admin/directory')
  @Roles(Role.ADMIN)
  adminDirectory() {
    return this.staffProfiles
      .listAll()
      .then((docs) => docs.map((d) => this.staffProfiles.toPublic(d)));
  }

  @Get('me')
  @Roles(Role.STAFF)
  me(@CurrentUser() user: JwtPayload) {
    return this.staffProfiles.ensureProfile(user.sub).then((p) =>
      this.staffProfiles.toPublic(p),
    );
  }

  @Patch('me')
  @Roles(Role.STAFF)
  updateMe(
    @CurrentUser() user: JwtPayload,
    @Body() dto: StaffUpdateSelfDto,
  ) {
    return this.staffProfiles
      .updateProfile(user.sub, { availabilityTimeZone: dto.availabilityTimeZone })
      .then((p) => this.staffProfiles.toPublic(p));
  }

  @Get('user/:userId')
  @Roles(Role.ADMIN, Role.MANAGER)
  getOne(@Param('userId') userId: string) {
    return this.staffProfiles.ensureProfile(userId).then((p) =>
      this.staffProfiles.toPublic(p),
    );
  }

  @Patch('user/:userId')
  @Roles(Role.ADMIN)
  adminUpdate(
    @Param('userId') userId: string,
    @Body() dto: UpdateStaffProfileDto,
  ) {
    return this.staffProfiles.updateProfile(userId, dto).then((p) =>
      this.staffProfiles.toPublic(p),
    );
  }

  /** Weekly targets & department for fairness analytics (managers: same venues only). */
  @Patch('user/:userId/targets')
  @Roles(Role.ADMIN, Role.MANAGER)
  async updateScheduleTargets(
    @CurrentUser() user: JwtPayload,
    @Param('userId') userId: string,
    @Body() dto: UpdateStaffScheduleTargetsDto,
  ) {
    if (user.role === Role.MANAGER) {
      await this.staffProfiles.assertManagerCanSetTargets(user.sub, userId);
    }
    const p = await this.staffProfiles.updateScheduleTargets(userId, dto);
    return this.staffProfiles.toPublic(p);
  }
}
