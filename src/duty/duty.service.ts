import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { ShiftStatus } from '../common/enums/shift-status.enum';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { LocationsService } from '../locations/locations.service';
import {
  ShiftAssignment,
  ShiftAssignmentDocument,
} from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../shifts/schemas/shift.schema';
import { StaffProfile, StaffProfileDocument } from '../staff-profiles/schemas/staff-profile.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import { Skill, SkillDocument } from '../skills/schemas/skill.schema';
import { DutySession, DutySessionDocument } from './schemas/duty-session.schema';

@Injectable()
export class DutyService {
  constructor(
    @InjectModel(DutySession.name)
    private readonly sessionModel: Model<DutySessionDocument>,
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(StaffProfile.name)
    private readonly profileModel: Model<StaffProfileDocument>,
    @InjectModel(Skill.name) private readonly skillModel: Model<SkillDocument>,
    private readonly locationsService: LocationsService,
    private readonly config: ConfigService,
  ) {}

  private earlyMs(): number {
    const min = Number(this.config.get('DUTY_CLOCK_IN_EARLY_MINUTES') ?? 30);
    return Math.max(0, min) * 60 * 1000;
  }

  private async requireAssignment(
    userId: string,
    shiftId: string,
  ): Promise<ShiftDocument> {
    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    if (shift.status !== ShiftStatus.PUBLISHED) {
      throw new BadRequestException('Shift is not published');
    }
    const a = await this.assignModel
      .findOne({
        shiftId: shift._id,
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (!a) throw new ForbiddenException('You are not assigned to this shift');
    return shift;
  }

  private assertInClockWindow(shift: ShiftDocument) {
    const now = Date.now();
    const start = shift.startUtc.getTime() - this.earlyMs();
    const end = shift.endUtc.getTime();
    if (now < start) {
      throw new BadRequestException('Too early to clock in for this shift');
    }
    if (now >= end) {
      throw new BadRequestException('This shift has already ended');
    }
  }

  async getMyClockableShift(actor: JwtPayload) {
    if (actor.role !== Role.STAFF) {
      return { shift: null as null };
    }
    const now = new Date();
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(actor.sub) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc || !sh.endUtc) continue;
      if (sh.status !== ShiftStatus.PUBLISHED) continue;
      try {
        this.assertInClockWindow(sh);
      } catch {
        continue;
      }
      const open = await this.sessionModel
        .findOne({
          userId: new Types.ObjectId(actor.sub),
          shiftId: sh._id,
          clockOutAt: { $exists: false },
        })
        .exec();
      return {
        shift: {
          id: sh._id.toString(),
          startUtc: sh.startUtc.toISOString(),
          endUtc: sh.endUtc.toISOString(),
          locationId: sh.locationId.toString(),
          alreadyClockedIn: !!open,
          sessionId: open?._id.toString(),
          breakStartedAt: open?.breakStartedAt?.toISOString(),
        },
      };
    }
    return { shift: null as null };
  }

  async clockIn(actor: JwtPayload, shiftId: string) {
    if (actor.role !== Role.STAFF) throw new ForbiddenException();
    const shift = await this.requireAssignment(actor.sub, shiftId);
    this.assertInClockWindow(shift);

    const open = await this.sessionModel
      .findOne({
        userId: new Types.ObjectId(actor.sub),
        clockOutAt: { $exists: false },
      })
      .exec();
    if (open) {
      throw new BadRequestException('Already clocked in. Clock out first.');
    }

    const doc = await this.sessionModel.create({
      userId: new Types.ObjectId(actor.sub),
      shiftId: shift._id,
      locationId: shift.locationId,
      clockInAt: new Date(),
    });
    return {
      sessionId: doc._id.toString(),
      clockInAt: doc.clockInAt.toISOString(),
    };
  }

  async clockOut(actor: JwtPayload) {
    if (actor.role !== Role.STAFF) throw new ForbiddenException();
    const open = await this.sessionModel
      .findOne({
        userId: new Types.ObjectId(actor.sub),
        clockOutAt: { $exists: false },
      })
      .exec();
    if (!open) throw new BadRequestException('Not clocked in');
    open.breakStartedAt = undefined;
    open.clockOutAt = new Date();
    await open.save();
    return { ok: true as const, clockOutAt: open.clockOutAt.toISOString() };
  }

  async startBreak(actor: JwtPayload) {
    if (actor.role !== Role.STAFF) throw new ForbiddenException();
    const open = await this.sessionModel
      .findOne({
        userId: new Types.ObjectId(actor.sub),
        clockOutAt: { $exists: false },
      })
      .exec();
    if (!open) throw new BadRequestException('Not clocked in');
    if (open.breakStartedAt) {
      throw new BadRequestException('Already on break');
    }
    open.breakStartedAt = new Date();
    await open.save();
    return { ok: true as const, breakStartedAt: open.breakStartedAt.toISOString() };
  }

  async endBreak(actor: JwtPayload) {
    if (actor.role !== Role.STAFF) throw new ForbiddenException();
    const open = await this.sessionModel
      .findOne({
        userId: new Types.ObjectId(actor.sub),
        clockOutAt: { $exists: false },
      })
      .exec();
    if (!open) throw new BadRequestException('Not clocked in');
    if (!open.breakStartedAt) throw new BadRequestException('Not on break');
    open.breakStartedAt = undefined;
    await open.save();
    return { ok: true as const };
  }

  async onDutyNow(actor: JwtPayload) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const sessions = await this.sessionModel
      .find({
        $or: [
          { clockOutAt: { $exists: false } },
          { clockOutAt: null },
        ],
      })
      .exec();
    if (!sessions.length) {
      return { generatedAt: new Date().toISOString(), locations: [] };
    }

    const userIds = [...new Set(sessions.map((s) => s.userId.toString()))];
    const shiftIds = [...new Set(sessions.map((s) => s.shiftId.toString()))];
    const locIds = [...new Set(sessions.map((s) => s.locationId.toString()))];

    const [users, shifts, locs, profiles] = await Promise.all([
      this.userModel.find({ _id: { $in: userIds } }).exec(),
      this.shiftModel.find({ _id: { $in: shiftIds } }).exec(),
      this.locationsService.listAccessible(actor),
      this.profileModel.find({ userId: { $in: userIds } }).exec(),
    ]);

    const skillIdSet = new Set(
      shifts.map((s) => s.requiredSkillId.toString()),
    );
    const skills = await this.skillModel
      .find({
        _id: { $in: [...skillIdSet].map((id) => new Types.ObjectId(id)) },
      })
      .exec();

    const userById = new Map(users.map((u) => [u._id.toString(), u]));
    const shiftById = new Map(shifts.map((s) => [s._id.toString(), s]));
    const locById = new Map(locs.map((l) => [l._id.toString(), l]));
    const profileByUser = new Map(
      profiles.map((p) => [p.userId.toString(), p]),
    );
    const skillById = new Map(skills.map((s) => [s._id.toString(), s.name]));

    const allowedLoc = new Set(locs.map((l) => l._id.toString()));

    type Row = {
      userId: string;
      name: string;
      roleLabel: string;
      department?: string;
      shiftStartUtc: string;
      shiftEndUtc: string;
      clockInAt: string;
      status: 'on_break' | 'on_duty';
      skillName: string;
    };

    const byLocation = new Map<
      string,
      { locationId: string; locationName: string; staff: Row[] }
    >();

    for (const s of sessions) {
      const lid = s.locationId.toString();
      if (!allowedLoc.has(lid)) continue;
      const u = userById.get(s.userId.toString());
      const sh = shiftById.get(s.shiftId.toString());
      if (!u || !sh) continue;
      const loc = locById.get(lid);
      const pr = profileByUser.get(s.userId.toString());
      const skillName =
        skillById.get(sh.requiredSkillId.toString()) ?? '—';
      const row: Row = {
        userId: u._id.toString(),
        name: `${u.firstName} ${u.lastName}`,
        roleLabel: u.role === Role.STAFF ? 'Staff' : u.role,
        department: pr?.department,
        shiftStartUtc: sh.startUtc.toISOString(),
        shiftEndUtc: sh.endUtc.toISOString(),
        clockInAt: s.clockInAt.toISOString(),
        status: s.breakStartedAt ? 'on_break' : 'on_duty',
        skillName,
      };
      const name = loc?.name ?? lid;
      const cur = byLocation.get(lid) ?? {
        locationId: lid,
        locationName: name,
        staff: [],
      };
      cur.staff.push(row);
      byLocation.set(lid, cur);
    }

    return {
      generatedAt: new Date().toISOString(),
      locations: [...byLocation.values()].sort((a, b) =>
        a.locationName.localeCompare(b.locationName),
      ),
    };
  }
}
