import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditModule } from '../audit/audit.module';
import { LocationsModule } from '../locations/locations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ShiftAssignment, ShiftAssignmentSchema } from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftSchema } from '../shifts/schemas/shift.schema';
import { ShiftsModule } from '../shifts/shifts.module';
import { SkillsModule } from '../skills/skills.module';
import { StaffProfilesModule } from '../staff-profiles/staff-profiles.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import { CoverageController } from './coverage.controller';
import { CoverageExpiryJob } from './coverage-expiry.job';
import { CoverageService } from './coverage.service';
import {
  CoverageRequest,
  CoverageRequestSchema,
} from './schemas/coverage-request.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CoverageRequest.name, schema: CoverageRequestSchema },
      { name: Shift.name, schema: ShiftSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: User.name, schema: UserSchema },
    ]),
    forwardRef(() => ShiftsModule),
    StaffProfilesModule,
    UsersModule,
    LocationsModule,
    SkillsModule,
    NotificationsModule,
    AuditModule,
  ],
  controllers: [CoverageController],
  providers: [CoverageService, CoverageExpiryJob],
  exports: [CoverageService],
})
export class CoverageModule {}
