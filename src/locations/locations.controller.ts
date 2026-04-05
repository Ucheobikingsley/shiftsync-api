import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { LocationsService } from './locations.service';

@Controller('locations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Get()
  @Roles(Role.ADMIN, Role.MANAGER, Role.STAFF)
  list(@CurrentUser() user: JwtPayload) {
    return this.locationsService.listAccessible(user).then((locs) =>
      locs.map((l) => ({
        id: l._id.toString(),
        name: l.name,
        code: l.code,
        timeZone: l.timeZone,
        address: l.address,
      })),
    );
  }

  @Get('admin/all')
  @Roles(Role.ADMIN)
  listAll() {
    return this.locationsService.listAllAdmin().then((locs) =>
      locs.map((l) => ({
        id: l._id.toString(),
        name: l.name,
        code: l.code,
        timeZone: l.timeZone,
        address: l.address,
      })),
    );
  }
}
