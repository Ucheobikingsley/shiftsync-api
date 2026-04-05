import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LocationsModule } from '../locations/locations.module';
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
import { DutyController } from './duty.controller';
import { DutyService } from './duty.service';
import { DutySession, DutySessionSchema } from './schemas/duty-session.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DutySession.name, schema: DutySessionSchema },
      { name: Shift.name, schema: ShiftSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: User.name, schema: UserSchema },
      { name: StaffProfile.name, schema: StaffProfileSchema },
      { name: Skill.name, schema: SkillSchema },
    ]),
    LocationsModule,
  ],
  controllers: [DutyController],
  providers: [DutyService],
})
export class DutyModule {}
