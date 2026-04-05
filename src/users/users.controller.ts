import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { CreateStaffDto } from './dto/create-staff.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @Roles(Role.ADMIN, Role.MANAGER, Role.STAFF)
  async me(@CurrentUser() user: JwtPayload) {
    const u = await this.usersService.findById(user.sub);
    if (!u) throw new NotFoundException('User not found');
    return this.usersService.toPublic(u);
  }

  @Get('colleagues')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  colleagues() {
    return this.usersService.listActiveStaffPublic();
  }

  @Get()
  @Roles(Role.ADMIN)
  list() {
    return this.usersService
      .listForAdmin()
      .then((users) => users.map((u) => this.usersService.toPublic(u)));
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreateUserDto) {
    return this.usersService
      .createFromDto(dto)
      .then((u) => this.usersService.toPublic(u));
  }

  /** Creates a staff login plus skills, certifications, and availability TZ. */
  @Post('staff')
  @Roles(Role.ADMIN, Role.MANAGER)
  createStaff(@CurrentUser() actor: JwtPayload, @Body() dto: CreateStaffDto) {
    return this.usersService.createStaff(dto, actor);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService
      .updateForAdmin(actor.sub, id, dto)
      .then((u) => this.usersService.toPublic(u));
  }
}
