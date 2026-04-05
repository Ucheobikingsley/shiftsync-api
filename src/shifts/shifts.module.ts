import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditModule } from '../audit/audit.module';
import { AvailabilityModule } from '../availability/availability.module';
import { CoverageModule } from '../coverage/coverage.module';
import { LocationsModule } from '../locations/locations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SchedulingLocksModule } from '../scheduling-locks/scheduling-locks.module';
import { StaffProfilesModule } from '../staff-profiles/staff-profiles.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import {
  ComplianceOverrideLog,
  ComplianceOverrideLogSchema,
} from './schemas/compliance-override-log.schema';
import { ShiftAssignment, ShiftAssignmentSchema } from './schemas/shift-assignment.schema';
import { Shift, ShiftSchema } from './schemas/shift.schema';
import { FairnessService } from './scheduling/fairness.service';
import { SchedulingValidationService } from './scheduling/scheduling-validation.service';
import { SuggestionService } from './scheduling/suggestion.service';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Shift.name, schema: ShiftSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: ComplianceOverrideLog.name, schema: ComplianceOverrideLogSchema },
      { name: User.name, schema: UserSchema },
    ]),
    LocationsModule,
    SchedulingLocksModule,
    AvailabilityModule,
    StaffProfilesModule,
    UsersModule,
    forwardRef(() => CoverageModule),
    NotificationsModule,
    AuditModule,
  ],
  controllers: [ShiftsController],
  providers: [
    ShiftsService,
    SchedulingValidationService,
    SuggestionService,
    FairnessService,
  ],
  exports: [ShiftsService, FairnessService, SchedulingValidationService],
})
export class ShiftsModule {}
