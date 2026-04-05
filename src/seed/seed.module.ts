import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  AvailabilityRecurring,
  AvailabilityRecurringSchema,
} from '../availability/schemas/availability-recurring.schema';
import { LocationsModule } from '../locations/locations.module';
import { Skill, SkillSchema } from '../skills/schemas/skill.schema';
import { SkillsModule } from '../skills/skills.module';
import {
  StaffProfile,
  StaffProfileSchema,
} from '../staff-profiles/schemas/staff-profile.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Location, LocationSchema } from '../locations/schemas/location.schema';
import { AdminSeedService } from './admin-seed.service';
import { SeedService } from './seed.service';
import { LocationsSeedService } from './locations-seed.service';
import { SkillsSeedService } from './skills-seed.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: StaffProfile.name, schema: StaffProfileSchema },
      { name: Location.name, schema: LocationSchema },
      { name: Skill.name, schema: SkillSchema },
      {
        name: AvailabilityRecurring.name,
        schema: AvailabilityRecurringSchema,
      },
    ]),
    LocationsModule,
    SkillsModule,
  ],
  providers: [
    SeedService,
    AdminSeedService,
    SkillsSeedService,
    LocationsSeedService,
  ],
  exports: [AdminSeedService, SkillsSeedService, LocationsSeedService],
})
export class SeedModule {}
