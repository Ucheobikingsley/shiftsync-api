import {
  Body,
  Controller,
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
import { CoverageService } from './coverage.service';
import { CreateDropDto } from './dto/create-drop.dto';
import { CreateSwapDto } from './dto/create-swap.dto';
import { RejectCoverageDto } from './dto/reject-coverage.dto';

@Controller('coverage')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoverageController {
  constructor(private readonly coverage: CoverageService) {}

  @Post('swap')
  @Roles(Role.STAFF)
  createSwap(@CurrentUser() actor: JwtPayload, @Body() dto: CreateSwapDto) {
    return this.coverage.createSwap(
      actor,
      dto.shiftId,
      dto.targetUserId,
      dto.message,
    );
  }

  @Post('drop')
  @Roles(Role.STAFF)
  createDrop(@CurrentUser() actor: JwtPayload, @Body() dto: CreateDropDto) {
    return this.coverage.createDrop(actor, dto.shiftId, dto.message);
  }

  @Post('pool/:id/claim')
  @Roles(Role.STAFF)
  claim(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.coverage.claimDrop(actor, id);
  }

  @Post(':id/accept')
  @Roles(Role.STAFF)
  accept(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.coverage.acceptSwap(actor, id);
  }

  @Post(':id/decline')
  @Roles(Role.STAFF)
  decline(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.coverage.declineSwap(actor, id);
  }

  @Post(':id/cancel')
  @Roles(Role.STAFF)
  cancel(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.coverage.cancelByInitiator(actor, id);
  }

  @Get('mine')
  @Roles(Role.STAFF, Role.MANAGER, Role.ADMIN)
  mine(@CurrentUser() actor: JwtPayload) {
    return this.coverage.listMine(actor);
  }

  @Get('pool')
  @Roles(Role.STAFF)
  pool(@CurrentUser() actor: JwtPayload) {
    return this.coverage.listPool(actor);
  }

  @Get('pending-approval')
  @Roles(Role.MANAGER, Role.ADMIN)
  pending(@CurrentUser() actor: JwtPayload) {
    return this.coverage.listPendingApproval(actor);
  }

  @Post(':id/approve')
  @Roles(Role.MANAGER, Role.ADMIN)
  approve(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.coverage.approve(actor, id);
  }

  @Post(':id/reject')
  @Roles(Role.MANAGER, Role.ADMIN)
  reject(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RejectCoverageDto,
  ) {
    return this.coverage.reject(actor, id, dto.reason);
  }
}
