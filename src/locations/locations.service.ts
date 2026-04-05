import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { StaffProfilesService } from '../staff-profiles/staff-profiles.service';
import { UsersService } from '../users/users.service';
import { Location, LocationDocument } from './schemas/location.schema';

/** Four Coastal Eats sites — staff are certified per `certifiedLocationIds` to these venues */
export const DEFAULT_LOCATIONS: ReadonlyArray<{
  name: string;
  code: string;
  timeZone: string;
  address: string;
}> = [
  {
    name: 'Harbor Grill — San Diego',
    code: 'SD-HG',
    timeZone: 'America/Los_Angeles',
    address: '100 Bayfront, San Diego, CA',
  },
  {
    name: 'Pacific Pier Kitchen',
    code: 'SD-PP',
    timeZone: 'America/Los_Angeles',
    address: '22 Pier St, San Diego, CA',
  },
  {
    name: 'Charleston Oyster House',
    code: 'CHS-OY',
    timeZone: 'America/New_York',
    address: '8 Market St, Charleston, SC',
  },
  {
    name: 'Lowcountry Bistro',
    code: 'CHS-LC',
    timeZone: 'America/New_York',
    address: '120 King St, Charleston, SC',
  },
];

@Injectable()
export class LocationsService {
  constructor(
    @InjectModel(Location.name) private locationModel: Model<LocationDocument>,
    private readonly usersService: UsersService,
    private readonly staffProfiles: StaffProfilesService,
  ) {}

  /**
   * Ensures each default venue exists (idempotent). Safe to run anytime.
   * Matches on unique `code`; inserts missing rows only.
   */
  async seedDefaults(): Promise<{ created: number }> {
    let created = 0;
    for (const row of DEFAULT_LOCATIONS) {
      const res = await this.locationModel.updateOne(
        { code: row.code },
        {
          $setOnInsert: {
            name: row.name,
            code: row.code,
            timeZone: row.timeZone,
            address: row.address,
          },
        },
        { upsert: true },
      );
      if (res.upsertedCount) created += 1;
    }
    return { created };
  }

  findById(id: string): Promise<LocationDocument | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.locationModel.findById(id).exec();
  }

  async requireById(id: string): Promise<LocationDocument> {
    const loc = await this.findById(id);
    if (!loc) throw new NotFoundException('Location not found');
    return loc;
  }

  async listAccessible(user: JwtPayload): Promise<LocationDocument[]> {
    const all = await this.locationModel.find().sort({ name: 1 }).exec();
    if (user.role === Role.ADMIN) return all;
    if (user.role === Role.MANAGER) {
      const u = await this.usersService.findById(user.sub);
      const ids = new Set(
        (u?.managedLocationIds ?? []).map((x) => x.toString()),
      );
      return all.filter((l) => ids.has(l._id.toString()));
    }
    const profile = await this.staffProfiles.findByUserId(user.sub);
    const cert = new Set(
      (profile?.certifiedLocationIds ?? []).map((x) => x.toString()),
    );
    return all.filter((l) => cert.has(l._id.toString()));
  }

  async assertCanAccessLocation(
    user: JwtPayload,
    locationId: string,
  ): Promise<void> {
    const ok = await this.listAccessible(user);
    if (!ok.some((l) => l._id.toString() === locationId)) {
      throw new ForbiddenException('No access to this location');
    }
  }

  async listAllAdmin(): Promise<LocationDocument[]> {
    return this.locationModel.find().sort({ name: 1 }).exec();
  }
}
