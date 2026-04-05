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
import { AvailabilityService } from './availability.service';
import { CreateExceptionDto } from './dto/exception.dto';
import { CreateRecurringDto } from './dto/recurring.dto';

@Controller('availability')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get('me/recurring')
  @Roles(Role.STAFF)
  myRecurring(@CurrentUser() user: JwtPayload) {
    return this.availability.listRecurring(user.sub);
  }

  @Post('me/recurring')
  @Roles(Role.STAFF)
  addMyRecurring(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateRecurringDto,
  ) {
    return this.availability.addRecurring(user.sub, dto);
  }

  @Delete('me/recurring/:id')
  @Roles(Role.STAFF)
  delMyRecurring(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.availability.deleteRecurring(user.sub, id);
  }

  @Get('me/exceptions')
  @Roles(Role.STAFF)
  myExceptions(@CurrentUser() user: JwtPayload) {
    return this.availability.listExceptions(user.sub);
  }

  @Post('me/exceptions')
  @Roles(Role.STAFF)
  addMyException(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateExceptionDto,
  ) {
    return this.availability.addException(user.sub, dto);
  }

  @Delete('me/exceptions/:id')
  @Roles(Role.STAFF)
  delMyException(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.availability.deleteException(user.sub, id);
  }

  @Get('user/:userId/recurring')
  @Roles(Role.ADMIN, Role.MANAGER)
  recurringForUser(@Param('userId') userId: string) {
    return this.availability.listRecurring(userId);
  }

  @Get('user/:userId/exceptions')
  @Roles(Role.ADMIN, Role.MANAGER)
  exceptionsForUser(@Param('userId') userId: string) {
    return this.availability.listExceptions(userId);
  }
}
