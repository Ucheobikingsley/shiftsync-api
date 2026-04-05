import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { AcquireSchedulingLockDto } from './dto/acquire-scheduling-lock.dto';
import { SchedulingLocksService } from './scheduling-locks.service';

@Controller('scheduling-locks')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SchedulingLocksController {
  constructor(private readonly locks: SchedulingLocksService) {}

  @Get()
  @Roles(Role.ADMIN, Role.MANAGER)
  list(@CurrentUser() user: JwtPayload) {
    return this.locks.listActive(user);
  }

  @Post()
  @Roles(Role.ADMIN, Role.MANAGER)
  acquire(@CurrentUser() user: JwtPayload, @Body() dto: AcquireSchedulingLockDto) {
    return this.locks.acquire(user, dto);
  }

  @Delete('staff/:staffUserId')
  @Roles(Role.ADMIN, Role.MANAGER)
  release(
    @CurrentUser() user: JwtPayload,
    @Param('staffUserId') staffUserId: string,
  ) {
    return this.locks.release(user, staffUserId);
  }
}
