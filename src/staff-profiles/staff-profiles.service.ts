import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import type { UpdateStaffScheduleTargetsDto } from './dto/update-staff-schedule-targets.dto';
import { StaffProfile, StaffProfileDocument } from './schemas/staff-profile.schema';

@Injectable()
export class StaffProfilesService {
  constructor(
    @InjectModel(StaffProfile.name)
    private readonly model: Model<StaffProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async findByUserId(userId: string): Promise<StaffProfileDocument | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    return this.model.findOne({ userId: new Types.ObjectId(userId) }).exec();
  }

  async requireForStaff(userId: string): Promise<StaffProfileDocument> {
    const p = await this.findByUserId(userId);
    if (!p) throw new NotFoundException('Staff profile not found');
    return p;
  }

  async createInitialProfile(
    userId: string,
    data: {
      skillIds: string[];
      certifiedLocationIds: string[];
      availabilityTimeZone?: string;
    },
  ): Promise<StaffProfileDocument> {
    const existing = await this.findByUserId(userId);
    if (existing) {
      throw new ConflictException('Staff profile already exists for this user');
    }
    return this.model.create({
      userId: new Types.ObjectId(userId),
      skillIds: data.skillIds.map((id) => new Types.ObjectId(id)),
      certifiedLocationIds: data.certifiedLocationIds.map(
        (id) => new Types.ObjectId(id),
      ),
      availabilityTimeZone: data.availabilityTimeZone ?? 'America/Los_Angeles',
    });
  }

  async ensureProfile(userId: string): Promise<StaffProfileDocument> {
    let p = await this.findByUserId(userId);
    if (!p) {
      p = await this.model.create({
        userId: new Types.ObjectId(userId),
        skillIds: [],
        certifiedLocationIds: [],
        availabilityTimeZone: 'America/Los_Angeles',
      });
    }
    return p;
  }

  async updateProfile(
    userId: string,
    patch: {
      skillIds?: string[];
      certifiedLocationIds?: string[];
      availabilityTimeZone?: string;
      weeklyTargetHours?: number;
      department?: string;
    },
  ): Promise<StaffProfileDocument> {
    const p = await this.ensureProfile(userId);
    if (patch.skillIds !== undefined) {
      p.skillIds = patch.skillIds.map((id) => new Types.ObjectId(id));
    }
    if (patch.certifiedLocationIds !== undefined) {
      p.certifiedLocationIds = patch.certifiedLocationIds.map(
        (id) => new Types.ObjectId(id),
      );
    }
    if (patch.availabilityTimeZone !== undefined) {
      p.availabilityTimeZone = patch.availabilityTimeZone;
    }
    if (patch.weeklyTargetHours !== undefined) {
      p.weeklyTargetHours = patch.weeklyTargetHours;
    }
    if (patch.department !== undefined) {
      const d = patch.department.trim();
      p.department = d.length ? d : undefined;
    }
    return p.save();
  }

  async assertManagerCanSetTargets(
    managerId: string,
    staffUserId: string,
  ): Promise<void> {
    const mgr = await this.userModel.findById(managerId).exec();
    if (!mgr || mgr.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const staff = await this.userModel.findById(staffUserId).exec();
    if (!staff || staff.role !== Role.STAFF) {
      throw new ForbiddenException();
    }
    const profile = await this.ensureProfile(staffUserId);
    const managed = new Set(
      (mgr.managedLocationIds ?? []).map((x) => x.toString()),
    );
    const ok = profile.certifiedLocationIds.some((id) =>
      managed.has(id.toString()),
    );
    if (!ok) throw new ForbiddenException();
  }

  async updateScheduleTargets(
    userId: string,
    dto: UpdateStaffScheduleTargetsDto,
  ): Promise<StaffProfileDocument> {
    const p = await this.ensureProfile(userId);
    if (dto.weeklyTargetHours !== undefined) {
      p.weeklyTargetHours = dto.weeklyTargetHours;
    }
    if (dto.department !== undefined) {
      const d = dto.department.trim();
      p.department = d.length ? d : undefined;
    }
    return p.save();
  }

  async listAll(): Promise<StaffProfileDocument[]> {
    return this.model.find().exec();
  }

  toPublic(p: StaffProfileDocument) {
    return {
      userId: p.userId.toString(),
      skillIds: p.skillIds.map((x) => x.toString()),
      certifiedLocationIds: p.certifiedLocationIds.map((x) => x.toString()),
      availabilityTimeZone: p.availabilityTimeZone,
      weeklyTargetHours: p.weeklyTargetHours,
      department: p.department,
    };
  }
}
