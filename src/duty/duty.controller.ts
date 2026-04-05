import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { DutyClockInDto } from './dto/clock-in.dto';
import { DutyService } from './duty.service';

@Controller('duty')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DutyController {
  constructor(private readonly duty: DutyService) {}

  @Get('me/shift')
  @Roles(Role.STAFF)
  myShift(@CurrentUser() user: JwtPayload) {
    return this.duty.getMyClockableShift(user);
  }

  @Get('on-duty-now')
  @Roles(Role.ADMIN, Role.MANAGER)
  onDutyNow(@CurrentUser() user: JwtPayload) {
    return this.duty.onDutyNow(user);
  }

  @Post('clock-in')
  @Roles(Role.STAFF)
  clockIn(@CurrentUser() user: JwtPayload, @Body() dto: DutyClockInDto) {
    return this.duty.clockIn(user, dto.shiftId);
  }

  @Post('clock-out')
  @Roles(Role.STAFF)
  clockOut(@CurrentUser() user: JwtPayload) {
    return this.duty.clockOut(user);
  }

  @Post('break/start')
  @Roles(Role.STAFF)
  startBreak(@CurrentUser() user: JwtPayload) {
    return this.duty.startBreak(user);
  }

  @Post('break/end')
  @Roles(Role.STAFF)
  endBreak(@CurrentUser() user: JwtPayload) {
    return this.duty.endBreak(user);
  }
}
