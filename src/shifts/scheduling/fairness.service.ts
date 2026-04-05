import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  endOfISOWeek,
  getISOWeek,
  getISOWeekYear,
  startOfISOWeek,
} from 'date-fns';
import { hoursBetween } from '../../common/utils/timezone.util';
import { Role } from '../../common/enums/role.enum';
import type { JwtPayload } from '../../common/interfaces/jwt-payload.interface';
import { User, UserDocument } from '../../users/schemas/user.schema';
import {
  ShiftAssignment,
  ShiftAssignmentDocument,
} from '../schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../schemas/shift.schema';

export interface StaffLoadRow {
  userId: string;
  name: string;
  hoursThisWeek: number;
  shiftCount: number;
}

export type ComplianceStatus = 'ok' | 'warn' | 'over';

export interface ComplianceDashboardRow extends StaffLoadRow {
  overtimeHours: number;
  estimatedOvertimeCostUsd: number;
  status: ComplianceStatus;
  contributingShifts?: { shiftId: string; startUtc: string; hours: number }[];
}

@Injectable()
export class FairnessService {
  constructor(
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    private readonly config: ConfigService,
  ) {}

  async weeklyLoadForLocation(
    locationId: string,
    weekAnchorUtc: Date,
  ): Promise<StaffLoadRow[]> {
    const wStart = startOfISOWeek(weekAnchorUtc);
    const wEnd = endOfISOWeek(weekAnchorUtc);
    const y = getISOWeekYear(weekAnchorUtc);
    const w = getISOWeek(weekAnchorUtc);

    const shifts = await this.shiftModel
      .find({
        locationId: new Types.ObjectId(locationId),
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();

    const shiftIds = shifts.map((s) => s._id);
    if (!shiftIds.length) return [];

    const assigns = await this.assignModel
      .find({ shiftId: { $in: shiftIds } })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    const byUser = new Map<string, { hours: number; count: number }>();

    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (getISOWeekYear(sh.startUtc) !== y || getISOWeek(sh.startUtc) !== w)
        continue;
      const uid = a.userId.toString();
      const prev = byUser.get(uid) ?? { hours: 0, count: 0 };
      prev.hours += hoursBetween(sh.startUtc, sh.endUtc);
      prev.count += 1;
      byUser.set(uid, prev);
    }

    const staffUsers = await this.userModel.find({ role: Role.STAFF }).exec();

    const rows: StaffLoadRow[] = [];
    for (const u of staffUsers) {
      const agg = byUser.get(u._id.toString());
      rows.push({
        userId: u._id.toString(),
        name: `${u.firstName} ${u.lastName}`,
        hoursThisWeek: agg?.hours ?? 0,
        shiftCount: agg?.count ?? 0,
      });
    }

    rows.sort((a, b) => b.hoursThisWeek - a.hoursThisWeek);
    return rows;
  }

  /** All venues combined — same ISO week as `weeklyLoadForLocation`. */
  async weeklyLoadGlobal(weekAnchorUtc: Date): Promise<StaffLoadRow[]> {
    const wStart = startOfISOWeek(weekAnchorUtc);
    const wEnd = endOfISOWeek(weekAnchorUtc);
    const y = getISOWeekYear(weekAnchorUtc);
    const w = getISOWeek(weekAnchorUtc);

    const shifts = await this.shiftModel
      .find({
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();

    const shiftIds = shifts.map((s) => s._id);
    const byUser = new Map<string, { hours: number; count: number }>();

    if (shiftIds.length > 0) {
      const assigns = await this.assignModel
        .find({ shiftId: { $in: shiftIds } })
        .populate<{ shiftId: ShiftDocument }>('shiftId')
        .exec();

      for (const a of assigns) {
        const sh = a.shiftId as unknown as ShiftDocument;
        if (!sh?.startUtc) continue;
        if (getISOWeekYear(sh.startUtc) !== y || getISOWeek(sh.startUtc) !== w)
          continue;
        const uid = a.userId.toString();
        const prev = byUser.get(uid) ?? { hours: 0, count: 0 };
        prev.hours += hoursBetween(sh.startUtc, sh.endUtc);
        prev.count += 1;
        byUser.set(uid, prev);
      }
    }

    const staffUsers = await this.userModel.find({ role: Role.STAFF }).exec();
    const rows: StaffLoadRow[] = [];
    for (const u of staffUsers) {
      const agg = byUser.get(u._id.toString());
      rows.push({
        userId: u._id.toString(),
        name: `${u.firstName} ${u.lastName}`,
        hoursThisWeek: agg?.hours ?? 0,
        shiftCount: agg?.count ?? 0,
      });
    }
    rows.sort((a, b) => b.hoursThisWeek - a.hoursThisWeek);
    return rows;
  }

  private weeklyCapHours(): number {
    return Number(
      this.config.get('COMPLIANCE_WEEKLY_MAX_HOURS') ??
        this.config.get('OVERTIME_WEEKLY_HOURS') ??
        40,
    );
  }

  private weeklyWarnHours(): number {
    return Number(this.config.get('COMPLIANCE_WEEKLY_WARN_HOURS') ?? 35);
  }

  private overtimeHourlyUsd(): number {
    return Number(this.config.get('COMPLIANCE_OVERTIME_HOURLY_USD') ?? 0);
  }

  private overtimeMultiplier(): number {
    return Number(this.config.get('COMPLIANCE_OVERTIME_MULTIPLIER') ?? 1.5);
  }

  private async contributingShiftsForUser(
    userId: string,
    weekAnchorUtc: Date,
  ): Promise<{ shiftId: string; startUtc: string; hours: number }[]> {
    const y = getISOWeekYear(weekAnchorUtc);
    const w = getISOWeek(weekAnchorUtc);
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();
    const out: { shiftId: string; startUtc: string; hours: number }[] = [];
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (getISOWeekYear(sh.startUtc) !== y || getISOWeek(sh.startUtc) !== w)
        continue;
      out.push({
        shiftId: sh._id.toString(),
        startUtc: sh.startUtc.toISOString(),
        hours: hoursBetween(sh.startUtc, sh.endUtc),
      });
    }
    out.sort((a, b) => a.startUtc.localeCompare(b.startUtc));
    return out;
  }

  /**
   * Manager dashboard: weekly hours vs compliance bands, projected OT cost,
   * and per-shift contributions for staff at or above the warning threshold.
   */
  async complianceDashboard(
    actor: JwtPayload,
    weekAnchorUtc: Date,
  ): Promise<{
    weekKey: string;
    weeklyCapHours: number;
    weeklyWarnHours: number;
    overtimeHourlyUsd: number;
    overtimeMultiplier: number;
    rows: ComplianceDashboardRow[];
  }> {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const cap = this.weeklyCapHours();
    const warn = this.weeklyWarnHours();
    const hourly = this.overtimeHourlyUsd();
    const mult = this.overtimeMultiplier();
    const base = await this.weeklyLoadGlobal(weekAnchorUtc);
    const y = getISOWeekYear(weekAnchorUtc);
    const w = getISOWeek(weekAnchorUtc);
    const weekKey = `${y}-W${String(w).padStart(2, '0')}`;

    const rows: ComplianceDashboardRow[] = [];
    for (const r of base) {
      const overtimeHours = Math.max(0, r.hoursThisWeek - cap);
      const estimatedOvertimeCostUsd = overtimeHours * hourly * mult;
      const status: ComplianceStatus =
        r.hoursThisWeek > cap
          ? 'over'
          : r.hoursThisWeek >= warn
            ? 'warn'
            : 'ok';
      let contributing: ComplianceDashboardRow['contributingShifts'];
      if (r.hoursThisWeek >= warn) {
        contributing = await this.contributingShiftsForUser(
          r.userId,
          weekAnchorUtc,
        );
      }
      rows.push({
        ...r,
        overtimeHours: Math.round(overtimeHours * 10) / 10,
        estimatedOvertimeCostUsd:
          Math.round(estimatedOvertimeCostUsd * 100) / 100,
        status,
        contributingShifts: contributing,
      });
    }
    rows.sort((a, b) => b.hoursThisWeek - a.hoursThisWeek);

    return {
      weekKey,
      weeklyCapHours: cap,
      weeklyWarnHours: warn,
      overtimeHourlyUsd: hourly,
      overtimeMultiplier: mult,
      rows,
    };
  }
}
