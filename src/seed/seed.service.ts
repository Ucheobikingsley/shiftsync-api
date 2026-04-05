import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import {
  AvailabilityRecurring,
  AvailabilityRecurringDocument,
} from '../availability/schemas/availability-recurring.schema';
import { Location, LocationDocument } from '../locations/schemas/location.schema';
import { LocationsService } from '../locations/locations.service';
import { Skill, SkillDocument } from '../skills/schemas/skill.schema';
import { SkillsService } from '../skills/skills.service';
import {
  StaffProfile,
  StaffProfileDocument,
} from '../staff-profiles/schemas/staff-profile.schema';
import { User, UserDocument } from '../users/schemas/user.schema';

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly locationsService: LocationsService,
    private readonly skillsService: SkillsService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(StaffProfile.name)
    private readonly staffModel: Model<StaffProfileDocument>,
    @InjectModel(Location.name)
    private readonly locationModel: Model<LocationDocument>,
    @InjectModel(Skill.name) private readonly skillModel: Model<SkillDocument>,
    @InjectModel(AvailabilityRecurring.name)
    private readonly recurringModel: Model<AvailabilityRecurringDocument>,
  ) {}

  async onModuleInit() {
    if (this.config.get('SEED_DEMO_DATA') !== 'true') return;
    await this.locationsService.seedDefaults();
    await this.skillsService.seedDefaults();
    const existing = await this.userModel.countDocuments();
    if (existing > 0) {
      this.logger.log('Users already exist; skipping user seed');
      return;
    }
    const locs = await this.locationModel.find().exec();
    const skills = await this.skillModel.find().exec();
    const sd = locs.filter((l) => l.timeZone === 'America/Los_Angeles');
    const chs = locs.filter((l) => l.timeZone === 'America/New_York');
    const server = skills.find((s) => s.code === 'SERVER');
    const cook = skills.find((s) => s.code === 'LINE_COOK');
    const bartender = skills.find((s) => s.code === 'BARTENDER');

    const passwordHash = await bcrypt.hash('CoastalEats!2026', 12);

    await this.userModel.create({
      email: 'admin@coastaleats.demo',
      passwordHash,
      firstName: 'Alex',
      lastName: 'Rivera',
      role: Role.ADMIN,
      managedLocationIds: [],
    });

    const manager = await this.userModel.create({
      email: 'manager@coastaleats.demo',
      passwordHash,
      firstName: 'Jordan',
      lastName: 'Lee',
      role: Role.MANAGER,
      managedLocationIds: sd.slice(0, 2).map((l) => l._id as Types.ObjectId),
    });

    const s1 = await this.userModel.create({
      email: 'sam@coastaleats.demo',
      passwordHash,
      firstName: 'Sam',
      lastName: 'Nguyen',
      role: Role.STAFF,
      managedLocationIds: [],
    });
    const s2 = await this.userModel.create({
      email: 'riley@coastaleats.demo',
      passwordHash,
      firstName: 'Riley',
      lastName: 'Patel',
      role: Role.STAFF,
      managedLocationIds: [],
    });
    const s3 = await this.userModel.create({
      email: 'taylor@coastaleats.demo',
      passwordHash,
      firstName: 'Taylor',
      lastName: 'Brooks',
      role: Role.STAFF,
      managedLocationIds: [],
    });

    const certSd = sd.map((l) => l._id as Types.ObjectId);
    const certChs = chs.map((l) => l._id as Types.ObjectId);

    await this.staffModel.create({
      userId: s1._id,
      skillIds: [server!._id, bartender!._id],
      certifiedLocationIds: certSd,
      availabilityTimeZone: 'America/Los_Angeles',
    });
    await this.staffModel.create({
      userId: s2._id,
      skillIds: [server!._id, cook!._id],
      certifiedLocationIds: [...certSd, ...certChs],
      availabilityTimeZone: 'America/Los_Angeles',
    });
    await this.staffModel.create({
      userId: s3._id,
      skillIds: [server!._id],
      certifiedLocationIds: certChs,
      availabilityTimeZone: 'America/New_York',
    });

    const addWeekdays = async (userId: Types.ObjectId) => {
      for (let d = 1; d <= 5; d++) {
        await this.recurringModel.create({
          userId,
          dayOfWeek: d,
          startMinute: 9 * 60,
          endMinute: 22 * 60,
        });
      }
    };
    await addWeekdays(s1._id as Types.ObjectId);
    await addWeekdays(s2._id as Types.ObjectId);
    await addWeekdays(s3._id as Types.ObjectId);

    this.logger.log(
      `Demo users seeded (admin@coastaleats.demo / manager@coastaleats.demo / sam@… / riley@… / taylor@… password: CoastalEats!2026). Manager id: ${manager._id}`,
    );
  }
}
