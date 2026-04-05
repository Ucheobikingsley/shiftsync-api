import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { hoursBetween, zonedWallClock } from '../common/utils/timezone.util';
import { Role } from '../common/enums/role.enum';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { Location, LocationDocument } from '../locations/schemas/location.schema';
import { LocationsService } from '../locations/locations.service';
import { Skill, SkillDocument } from '../skills/schemas/skill.schema';
import {
  ShiftAssignment,
  ShiftAssignmentDocument,
} from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../shifts/schemas/shift.schema';
import { StaffProfile, StaffProfileDocument } from '../staff-profiles/schemas/staff-profile.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import type { FairnessReportQueryDto } from './dto/fairness-report-query.dto';
import type { UpdateFairnessSettingsDto } from './dto/update-fairness-settings.dto';
import {
  FairnessSettings,
  FairnessSettingsDocument,
  type PremiumShiftRule,
} from './schemas/fairness-settings.schema';

export const DEFAULT_PREMIUM_RULES: PremiumShiftRule[] = [
  { label: 'Friday evening', dayOfWeek: 5, startHour: 17, endHour: 24 },
  { label: 'Saturday evening', dayOfWeek: 6, startHour: 17, endHour: 24 },
];

type StaffAgg = {
  totalHours: number;
  shiftCount: number;
  premiumCount: number;
};

function giniNonnegative(values: number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((s, v) => s + v, 0);
  if (sum === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) weighted += (2 * (i + 1) - n - 1) * sorted[i];
  return weighted / (n * sum);
}

function teamFairnessLabel(g: number): 'balanced' | 'moderate' | 'skewed' {
  if (g <= 0.1) return 'balanced';
  if (g <= 0.25) return 'moderate';
  return 'skewed';
}

@Injectable()
export class FairnessAnalyticsService {
  constructor(
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(StaffProfile.name)
    private readonly profileModel: Model<StaffProfileDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    @InjectModel(Skill.name) private readonly skillModel: Model<SkillDocument>,
    @InjectModel(FairnessSettings.name)
    private readonly fairnessSettingsModel: Model<FairnessSettingsDocument>,
    private readonly locationsService: LocationsService,
  ) {}

  private parseRange(fromUtc: string, toUtc: string): { from: Date; to: Date } {
    const from = new Date(fromUtc);
    const to = new Date(toUtc);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid date range');
    }
    if (from >= to) {
      throw new BadRequestException('fromUtc must be before toUtc');
    }
    return { from, to };
  }

  async getEffectivePremiumRules(): Promise<PremiumShiftRule[]> {
    const doc = await this.fairnessSettingsModel.findOne({ key: 'default' }).exec();
    const rules = doc?.premiumRules ?? [];
    if (rules.length === 0) return [...DEFAULT_PREMIUM_RULES];
    return rules.map((r) => ({
      label: r.label,
      dayOfWeek: r.dayOfWeek,
      startHour: r.startHour,
      endHour: r.endHour,
    }));
  }

  async getSettings(): Promise<{ premiumRules: PremiumShiftRule[] }> {
    const doc = await this.fairnessSettingsModel.findOne({ key: 'default' }).exec();
    const stored = doc?.premiumRules ?? [];
    return {
      premiumRules:
        stored.length > 0
          ? stored.map((r) => ({
              label: r.label,
              dayOfWeek: r.dayOfWeek,
              startHour: r.startHour,
              endHour: r.endHour,
            }))
          : [...DEFAULT_PREMIUM_RULES],
    };
  }

  async updateSettings(
    dto: UpdateFairnessSettingsDto,
  ): Promise<{ premiumRules: PremiumShiftRule[] }> {
    await this.fairnessSettingsModel.findOneAndUpdate(
      { key: 'default' },
      { $set: { premiumRules: dto.premiumRules } },
      { upsert: true, new: true },
    );
    return { premiumRules: dto.premiumRules };
  }

  private matchPremiumAtShiftStart(
    startUtc: Date,
    venueTz: string,
    rules: PremiumShiftRule[],
  ): { premium: boolean; labels: string[] } {
    const { dayOfWeek, minutesFromMidnight } = zonedWallClock(startUtc, venueTz);
    const labels: string[] = [];
    for (const r of rules) {
      if (r.dayOfWeek !== dayOfWeek) continue;
      const startM = r.startHour * 60;
      const endM = r.endHour * 60;
      if (minutesFromMidnight >= startM && minutesFromMidnight < endM) {
        labels.push(r.label);
      }
    }
    return { premium: labels.length > 0, labels };
  }

  private async assertManagerCanViewStaff(
    actor: JwtPayload,
    staffUserId: string,
  ): Promise<void> {
    if (actor.role === Role.ADMIN) return;
    if (actor.role !== Role.MANAGER) throw new ForbiddenException();
    const mgr = await this.userModel.findById(actor.sub).exec();
    if (!mgr) throw new ForbiddenException();
    const profile = await this.profileModel
      .findOne({ userId: new Types.ObjectId(staffUserId) })
      .exec();
    if (!profile) throw new NotFoundException('Staff profile not found');
    const managed = new Set(
      (mgr.managedLocationIds ?? []).map((x) => x.toString()),
    );
    const ok = profile.certifiedLocationIds.some((id) =>
      managed.has(id.toString()),
    );
    if (!ok) throw new ForbiddenException();
  }

  private async buildLocationTzMap(
    locationIds: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    const uniq = [...new Set(locationIds.map((id) => id.toString()))];
    const map = new Map<string, string>();
    if (!uniq.length) return map;
    const locs = await this.locationModel
      .find({ _id: { $in: uniq.map((id) => new Types.ObjectId(id)) } })
      .exec();
    for (const l of locs) {
      map.set(l._id.toString(), l.timeZone);
    }
    return map;
  }

  private async buildSkillNameMap(
    skillIds: Types.ObjectId[],
  ): Promise<Map<string, string>> {
    const uniq = [...new Set(skillIds.map((id) => id.toString()))];
    const map = new Map<string, string>();
    if (!uniq.length) return map;
    const skills = await this.skillModel
      .find({ _id: { $in: uniq.map((id) => new Types.ObjectId(id)) } })
      .exec();
    for (const s of skills) {
      map.set(s._id.toString(), s.name);
    }
    return map;
  }

  async report(actor: JwtPayload, query: FairnessReportQueryDto) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const { from, to } = this.parseRange(query.fromUtc, query.toUtc);
    const periodMs = to.getTime() - from.getTime();
    const periodWeeks = periodMs / (7 * 24 * 60 * 60 * 1000);

    const accessible = await this.locationsService.listAccessible(actor);
    let allowedLocIds = accessible.map((l) => l._id.toString());
    if (query.locationId) {
      await this.locationsService.assertCanAccessLocation(actor, query.locationId);
      allowedLocIds = [query.locationId];
    }

    const shiftFilter: Record<string, unknown> = {
      startUtc: { $gte: from, $lte: to },
      locationId: {
        $in: allowedLocIds.map((id) => new Types.ObjectId(id)),
      },
    };
    if (query.skillId) {
      shiftFilter.requiredSkillId = new Types.ObjectId(query.skillId);
    }

    const shifts = await this.shiftModel.find(shiftFilter).exec();
    const shiftIds = shifts.map((s) => s._id);
    const shiftById = new Map(shifts.map((s) => [s._id.toString(), s]));

    const profiles = await this.profileModel.find().exec();
    const profileByUser = new Map(
      profiles.map((p) => [p.userId.toString(), p]),
    );

    const staffUsers = await this.userModel.find({ role: Role.STAFF }).exec();
    let staffList = staffUsers;
    if (query.department?.trim()) {
      const dep = query.department.trim().toLowerCase();
      staffList = staffUsers.filter((u) => {
        const pr = profileByUser.get(u._id.toString());
        return (pr?.department ?? '').trim().toLowerCase() === dep;
      });
    }
    const allowedStaffIds = new Set(staffList.map((u) => u._id.toString()));

    const rules = await this.getEffectivePremiumRules();

    const assigns =
      shiftIds.length === 0
        ? []
        : await this.assignModel
            .find({ shiftId: { $in: shiftIds } })
            .populate<{ shiftId: ShiftDocument }>('shiftId')
            .exec();

    const locTzMap = await this.buildLocationTzMap(
      shifts.map((s) => s.locationId as Types.ObjectId),
    );

    const agg = new Map<string, StaffAgg>();
    for (const uid of allowedStaffIds) {
      agg.set(uid, { totalHours: 0, shiftCount: 0, premiumCount: 0 });
    }

    for (const a of assigns) {
      const uid = a.userId.toString();
      if (!allowedStaffIds.has(uid)) continue;
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc || !sh.endUtc) continue;
      const sid = sh._id?.toString();
      const full = sid ? shiftById.get(sid) : undefined;
      if (!full) continue;

      const locId = full.locationId.toString();
      const tz = locTzMap.get(locId) ?? 'UTC';
      const h = hoursBetween(sh.startUtc, sh.endUtc);
      const { premium } = this.matchPremiumAtShiftStart(sh.startUtc, tz, rules);

      const cur = agg.get(uid)!;
      cur.totalHours += h;
      cur.shiftCount += 1;
      if (premium) cur.premiumCount += 1;
    }

    const n = staffList.length;
    const premiumCounts = staffList.map(
      (u) => agg.get(u._id.toString())?.premiumCount ?? 0,
    );
    const totalPremium = premiumCounts.reduce((s, c) => s + c, 0);
    const gini = giniNonnegative(premiumCounts);
    const fairnessIndicator = teamFairnessLabel(gini);
    const expectedPremium = n > 0 ? totalPremium / n : 0;

    const rows = staffList.map((u) => {
      const id = u._id.toString();
      const a = agg.get(id)!;
      const pr = profileByUser.get(id);
      const avgHoursPerShift =
        a.shiftCount > 0 ? a.totalHours / a.shiftCount : 0;
      const premiumSharePercent =
        totalPremium > 0 ? (100 * a.premiumCount) / totalPremium : 0;

      let fairnessScore = 100;
      let premiumBand: 'under' | 'typical' | 'over' = 'typical';
      if (totalPremium > 0 && n > 0 && expectedPremium > 0) {
        const dev = Math.abs(a.premiumCount - expectedPremium);
        fairnessScore = Math.round(
          100 * Math.max(0, 1 - Math.min(1, dev / (2 * expectedPremium))),
        );
        if (a.premiumCount < expectedPremium * 0.75) premiumBand = 'under';
        else if (a.premiumCount > expectedPremium * 1.25) premiumBand = 'over';
      }

      const weeklyTarget = pr?.weeklyTargetHours;
      let targetHoursInPeriod: number | undefined;
      let scheduleBand: 'no_target' | 'under' | 'balanced' | 'over' =
        'no_target';
      if (weeklyTarget !== undefined && weeklyTarget !== null) {
        targetHoursInPeriod = Math.round(weeklyTarget * periodWeeks * 10) / 10;
        const t = targetHoursInPeriod;
        if (a.totalHours < t * 0.9) scheduleBand = 'under';
        else if (a.totalHours > t * 1.1) scheduleBand = 'over';
        else scheduleBand = 'balanced';
      }

      return {
        userId: id,
        name: `${u.firstName} ${u.lastName}`,
        department: pr?.department,
        totalHours: Math.round(a.totalHours * 10) / 10,
        shiftCount: a.shiftCount,
        avgHoursPerShift: Math.round(avgHoursPerShift * 10) / 10,
        premiumShiftCount: a.premiumCount,
        premiumSharePercent: Math.round(premiumSharePercent * 10) / 10,
        fairnessScore,
        premiumBand,
        weeklyTargetHours: weeklyTarget,
        targetHoursInPeriod,
        scheduleBand,
      };
    });

    rows.sort((a, b) => b.totalHours - a.totalHours);

    return {
      fromUtc: from.toISOString(),
      toUtc: to.toISOString(),
      periodWeeks: Math.round(periodWeeks * 100) / 100,
      premiumRules: rules,
      team: {
        totalPremiumAssignments: totalPremium,
        giniPremiumShiftShares: Math.round(gini * 1000) / 1000,
        fairnessIndicator,
        staffCount: n,
      },
      rows,
    };
  }

  async staffBreakdown(
    actor: JwtPayload,
    staffUserId: string,
    query: FairnessReportQueryDto,
  ) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    await this.assertManagerCanViewStaff(actor, staffUserId);

    const u = await this.userModel.findById(staffUserId).exec();
    if (!u || u.role !== Role.STAFF) throw new NotFoundException('Staff not found');

    const { from, to } = this.parseRange(query.fromUtc, query.toUtc);

    const accessible = await this.locationsService.listAccessible(actor);
    let allowedLocIds = accessible.map((l) => l._id.toString());
    if (query.locationId) {
      await this.locationsService.assertCanAccessLocation(actor, query.locationId);
      allowedLocIds = [query.locationId];
    }

    const shiftFilter: Record<string, unknown> = {
      startUtc: { $gte: from, $lte: to },
      locationId: {
        $in: allowedLocIds.map((id) => new Types.ObjectId(id)),
      },
    };
    if (query.skillId) {
      shiftFilter.requiredSkillId = new Types.ObjectId(query.skillId);
    }

    const shifts = await this.shiftModel.find(shiftFilter).exec();
    const shiftIds = shifts.map((s) => s._id);
    if (!shiftIds.length) {
      return {
        userId: staffUserId,
        name: `${u.firstName} ${u.lastName}`,
        shifts: [],
      };
    }

    const assigns = await this.assignModel
      .find({
        userId: new Types.ObjectId(staffUserId),
        shiftId: { $in: shiftIds },
      })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    const rules = await this.getEffectivePremiumRules();
    const locTzMap = await this.buildLocationTzMap(
      shifts.map((s) => s.locationId as Types.ObjectId),
    );
    const locDocs = await this.locationModel
      .find({
        _id: { $in: shifts.map((s) => s.locationId) },
      })
      .exec();
    const locNameById = new Map(locDocs.map((l) => [l._id.toString(), l.name]));

    const skillIds = [...new Set(shifts.map((s) => s.requiredSkillId.toString()))].map(
      (id) => new Types.ObjectId(id),
    );
    const skillNameMap = await this.buildSkillNameMap(skillIds);

    const out: {
      shiftId: string;
      startUtc: string;
      endUtc: string;
      hours: number;
      premium: boolean;
      premiumLabels: string[];
      locationId: string;
      locationName: string;
      skillName: string;
    }[] = [];

    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc || !sh.endUtc) continue;
      const locId = sh.locationId.toString();
      const tz = locTzMap.get(locId) ?? 'UTC';
      const { premium, labels } = this.matchPremiumAtShiftStart(
        sh.startUtc,
        tz,
        rules,
      );
      const skillId = sh.requiredSkillId.toString();
      out.push({
        shiftId: sh._id.toString(),
        startUtc: sh.startUtc.toISOString(),
        endUtc: sh.endUtc.toISOString(),
        hours: Math.round(hoursBetween(sh.startUtc, sh.endUtc) * 10) / 10,
        premium,
        premiumLabels: labels,
        locationId: locId,
        locationName: locNameById.get(locId) ?? '—',
        skillName: skillNameMap.get(skillId) ?? '—',
      });
    }

    out.sort((a, b) => a.startUtc.localeCompare(b.startUtc));

    return {
      userId: staffUserId,
      name: `${u.firstName} ${u.lastName}`,
      shifts: out,
    };
  }
}
