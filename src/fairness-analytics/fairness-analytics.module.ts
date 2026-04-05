import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LocationsModule } from '../locations/locations.module';
import { Location, LocationSchema } from '../locations/schemas/location.schema';
import { Skill, SkillSchema } from '../skills/schemas/skill.schema';
import {
  ShiftAssignment,
  ShiftAssignmentSchema,
} from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftSchema } from '../shifts/schemas/shift.schema';
import {
  StaffProfile,
  StaffProfileSchema,
} from '../staff-profiles/schemas/staff-profile.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { FairnessAnalyticsController } from './fairness-analytics.controller';
import { FairnessAnalyticsService } from './fairness-analytics.service';
import {
  FairnessSettings,
  FairnessSettingsSchema,
} from './schemas/fairness-settings.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FairnessSettings.name, schema: FairnessSettingsSchema },
      { name: Shift.name, schema: ShiftSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: User.name, schema: UserSchema },
      { name: StaffProfile.name, schema: StaffProfileSchema },
      { name: Location.name, schema: LocationSchema },
      { name: Skill.name, schema: SkillSchema },
    ]),
    LocationsModule,
  ],
  controllers: [FairnessAnalyticsController],
  providers: [FairnessAnalyticsService],
})
export class FairnessAnalyticsModule {}
