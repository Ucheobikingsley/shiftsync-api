import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { addDays, format, parseISO } from 'date-fns';
import { ConfigService } from '@nestjs/config';
import { AvailabilityService } from '../../availability/availability.service';
import { AvailabilityExceptionKind } from '../../availability/schemas/availability-exception.schema';
import {
  hoursBetween,
  intervalContainedInWindow,
  intervalsOverlapUtc,
  zonedWallClock,
} from '../../common/utils/timezone.util';
import { LocationsService } from '../../locations/locations.service';
import { StaffProfilesService } from '../../staff-profiles/staff-profiles.service';
import { UsersService } from '../../users/users.service';
import { ShiftAssignment, ShiftAssignmentDocument } from '../schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../schemas/shift.schema';

export type AssignmentValidationCode =
  | 'WEEKLY_MAX'
  | 'DAILY_MAX'
  | 'CONSECUTIVE_OVERRIDE_REQUIRED';

export interface ComplianceAssignmentMetrics {
  projectedWeeklyHours: number;
  projectedDailyHours: number;
  consecutiveWorkingDays: number;
}

export interface AssignmentValidation {
  ok: boolean;
  message?: string;
  /** Non-blocking hints (e.g. overtime, approaching limits) */
  warnings?: string[];
  code?: AssignmentValidationCode;
  metrics?: ComplianceAssignmentMetrics;
}

@Injectable()
export class SchedulingValidationService {
  constructor(
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    private readonly staffProfiles: StaffProfilesService,
    private readonly usersService: UsersService,
    private readonly locationsService: LocationsService,
    private readonly availabilityService: AvailabilityService,
    private readonly config: ConfigService,
  ) {}

  private minRestHours(): number {
    return Number(
      this.config.get('MIN_REST_BETWEEN_SHIFTS_HOURS') ?? 10,
    );
  }

  private weeklyWarnHours(): number {
    return Number(this.config.get('COMPLIANCE_WEEKLY_WARN_HOURS') ?? 35);
  }

  private weeklyMaxHours(): number {
    return Number(
      this.config.get('COMPLIANCE_WEEKLY_MAX_HOURS') ??
        this.config.get('OVERTIME_WEEKLY_HOURS') ??
        40,
    );
  }

  private dailyWarnHours(): number {
    return Number(this.config.get('COMPLIANCE_DAILY_WARN_HOURS') ?? 8);
  }

  private dailyMaxHours(): number {
    return Number(this.config.get('COMPLIANCE_DAILY_MAX_HOURS') ?? 12);
  }

  async validateAssignment(
    shift: ShiftDocument,
    staffUserId: string,
    options?: {
      excludeShiftId?: string;
      complianceOverrideReason?: string;
    },
  ): Promise<AssignmentValidation> {
    const warnings: string[] = [];
    const user = await this.usersService.findById(staffUserId);
    if (!user) {
      return { ok: false, message: 'User not found' };
    }
    const displayName = `${user.firstName} ${user.lastName}`.trim();
    const profile = await this.staffProfiles.findByUserId(staffUserId);
    if (!profile) {
      return {
        ok: false,
        message: `${displayName} cannot be assigned: no staff profile on file`,
      };
    }

    const skillId = shift.requiredSkillId.toString();
    if (!profile.skillIds.some((s) => s.toString() === skillId)) {
      return {
        ok: false,
        message: `${displayName} cannot be assigned: missing required skill for this shift`,
      };
    }

    const locId = shift.locationId.toString();
    if (!profile.certifiedLocationIds.some((l) => l.toString() === locId)) {
      const loc = await this.locationsService.findById(locId);
      const locName = loc?.name ?? 'that location';
      return {
        ok: false,
        message: `${displayName} cannot be assigned: not certified for ${locName}`,
      };
    }

    const avail = await this.checkAvailability(
      staffUserId,
      profile.availabilityTimeZone ?? 'America/Los_Angeles',
      shift.startUtc,
      shift.endUtc,
    );
    if (!avail.ok) {
      return { ok: false, message: `${displayName} cannot be assigned: ${avail.detail}` };
    }

    const overlap = await this.checkDoubleBooking(
      staffUserId,
      shift.startUtc,
      shift.endUtc,
      options?.excludeShiftId,
    );
    if (!overlap.ok) {
      return {
        ok: false,
        message: `${displayName} cannot be assigned: ${overlap.detail}`,
      };
    }

    const rest = await this.checkMinRest(
      staffUserId,
      shift.startUtc,
      shift.endUtc,
      options?.excludeShiftId,
    );
    if (!rest.ok) {
      return {
        ok: false,
        message: `${displayName} cannot be assigned: ${rest.detail}`,
      };
    }

    const anchorTz = profile.availabilityTimeZone ?? 'America/Los_Angeles';
    const weeklyH = await this.projectedWeeklyHours(
      staffUserId,
      shift.startUtc,
      shift,
      options?.excludeShiftId,
    );
    const dayYmd = zonedWallClock(shift.startUtc, anchorTz).localDate;
    const dailyH = await this.hoursScheduledOnLocalDate(
      staffUserId,
      dayYmd,
      anchorTz,
      shift,
      options?.excludeShiftId,
    );

    const candDays = new Set(
      this.localDatesTouchingInterval(
        shift.startUtc,
        shift.endUtc,
        anchorTz,
      ),
    );
    const existingDates = await this.collectExistingWorkDates(
      staffUserId,
      anchorTz,
      options?.excludeShiftId,
    );
    const mergedDates = new Set<string>([...existingDates, ...candDays]);
    const sortedDates = [...mergedDates].sort();
    const streak = this.maxConsecutiveRunTouching(sortedDates, candDays);

    const metrics: ComplianceAssignmentMetrics = {
      projectedWeeklyHours: Math.round(weeklyH * 10) / 10,
      projectedDailyHours: Math.round(dailyH * 10) / 10,
      consecutiveWorkingDays: streak,
    };

    const wMax = this.weeklyMaxHours();
    const wWarn = this.weeklyWarnHours();
    const dMax = this.dailyMaxHours();
    const dWarn = this.dailyWarnHours();

    if (weeklyH > wMax) {
      return {
        ok: false,
        code: 'WEEKLY_MAX',
        message: `${displayName} would exceed the weekly cap (${wMax}h) after this assignment (about ${weeklyH.toFixed(1)}h in the ISO week).`,
        metrics,
      };
    }

    if (dailyH > dMax) {
      return {
        ok: false,
        code: 'DAILY_MAX',
        message: `${displayName} would exceed the daily cap (${dMax}h) on ${dayYmd} in their availability timezone (about ${dailyH.toFixed(1)}h scheduled).`,
        metrics,
      };
    }

    if (weeklyH >= wWarn) {
      warnings.push(
        `${displayName} would be at about ${weeklyH.toFixed(1)}h this ISO week (warning at ${wWarn}h+).`,
      );
    }

    if (dailyH > dWarn) {
      warnings.push(
        `About ${dailyH.toFixed(1)}h scheduled on ${dayYmd} in availability timezone (warning above ${dWarn}h/day).`,
      );
    }

    if (streak >= 7) {
      const reason = options?.complianceOverrideReason?.trim() ?? '';
      if (reason.length < 15) {
        return {
          ok: false,
          code: 'CONSECUTIVE_OVERRIDE_REQUIRED',
          message: `${displayName} would be on ${streak} consecutive working days. A manager must provide complianceOverrideReason (min. 15 characters) to proceed.`,
          metrics,
        };
      }
      warnings.push(
        `Manager override recorded: ${streak} consecutive working days (policy normally limits at 6 without override).`,
      );
    } else if (streak === 6) {
      warnings.push(
        `This would be ${streak} consecutive working days for ${displayName} — the next assignment would require a documented manager override.`,
      );
    }

    return {
      ok: true,
      warnings: warnings.length ? warnings : undefined,
      metrics,
    };
  }

  private async checkAvailability(
    userId: string,
    anchorTz: string,
    startUtc: Date,
    endUtc: Date,
  ): Promise<{ ok: boolean; detail?: string }> {
    const s = zonedWallClock(startUtc, anchorTz);
    const e = zonedWallClock(endUtc, anchorTz);
    if (s.localDate !== e.localDate) {
      return {
        ok: false,
        detail:
          'shift crosses midnight in your availability timezone; enter a shorter shift or adjust availability',
      };
    }

    const recurring = await this.availabilityService.listRecurring(userId);
    const exceptions = await this.availabilityService.listExceptions(userId);

    for (const ex of exceptions) {
      if (ex.localDate !== s.localDate) continue;
      if (ex.kind === AvailabilityExceptionKind.UNAVAILABLE_FULL_DAY) {
        return { ok: false, detail: 'marked unavailable for this entire day' };
      }
      if (
        ex.kind === AvailabilityExceptionKind.UNAVAILABLE_WINDOW &&
        ex.startMinute != null &&
        ex.endMinute != null
      ) {
        const overlaps =
          s.minutesFromMidnight < ex.endMinute &&
          e.minutesFromMidnight > ex.startMinute;
        if (overlaps) {
          return {
            ok: false,
            detail: 'conflicts with a time-off exception on this date',
          };
        }
      }
    }

    let coveredByRecurring = false;
    for (const r of recurring) {
      if (r.dayOfWeek !== s.dayOfWeek) continue;
      if (
        intervalContainedInWindow(
          s.minutesFromMidnight,
          e.minutesFromMidnight,
          r.startMinute,
          r.endMinute,
        )
      ) {
        coveredByRecurring = true;
        break;
      }
    }

    if (!coveredByRecurring) {
      for (const ex of exceptions) {
        if (ex.localDate !== s.localDate) continue;
        if (
          ex.kind === AvailabilityExceptionKind.AVAILABLE_WINDOW &&
          ex.startMinute != null &&
          ex.endMinute != null &&
          intervalContainedInWindow(
            s.minutesFromMidnight,
            e.minutesFromMidnight,
            ex.startMinute,
            ex.endMinute,
          )
        ) {
          coveredByRecurring = true;
          break;
        }
      }
    }

    if (!coveredByRecurring) {
      return {
        ok: false,
        detail: 'outside stated weekly availability for this day',
      };
    }

    return { ok: true };
  }

  private async checkDoubleBooking(
    userId: string,
    startUtc: Date,
    endUtc: Date,
    excludeShiftId?: string,
  ): Promise<{ ok: boolean; detail?: string }> {
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    for (const a of assigns) {
      const other = a.shiftId as unknown as ShiftDocument;
      if (!other?.startUtc) continue;
      if (excludeShiftId && other._id.toString() === excludeShiftId) continue;
      if (
        intervalsOverlapUtc(startUtc, endUtc, other.startUtc, other.endUtc)
      ) {
        const loc = await this.locationsService.findById(
          other.locationId.toString(),
        );
        const name = loc?.name ?? 'another location';
        return {
          ok: false,
          detail: `overlaps with another shift at ${name}`,
        };
      }
    }
    return { ok: true };
  }

  private async checkMinRest(
    userId: string,
    startUtc: Date,
    endUtc: Date,
    excludeShiftId?: string,
  ): Promise<{ ok: boolean; detail?: string }> {
    const minH = this.minRestHours();
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    const intervals: { start: Date; end: Date; loc?: string }[] = [
      { start: startUtc, end: endUtc },
    ];
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (excludeShiftId && sh._id.toString() === excludeShiftId) continue;
      const loc = await this.locationsService.findById(sh.locationId.toString());
      intervals.push({
        start: sh.startUtc,
        end: sh.endUtc,
        loc: loc?.name,
      });
    }

    intervals.sort((a, b) => a.start.getTime() - b.start.getTime());

    for (let i = 1; i < intervals.length; i++) {
      const prev = intervals[i - 1];
      const cur = intervals[i];
      if (prev.end <= cur.start) {
        const gap = hoursBetween(prev.end, cur.start);
        if (gap < minH) {
          return {
            ok: false,
            detail: `needs at least ${minH} hours rest between shifts (gap after another shift is about ${gap.toFixed(1)}h)`,
          };
        }
      }
    }
    return { ok: true };
  }

  /** ISO week sum of assigned hours plus candidate shift */
  private async projectedWeeklyHours(
    userId: string,
    anchor: Date,
    candidate: ShiftDocument,
    excludeShiftId?: string,
  ): Promise<number> {
    const { getISOWeek, getISOWeekYear, startOfISOWeek, endOfISOWeek } =
      await import('date-fns');
    const y = getISOWeekYear(anchor);
    const w = getISOWeek(anchor);
    const wStart = startOfISOWeek(anchor);
    const wEnd = endOfISOWeek(anchor);

    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    let total = 0;
    const addHours = (s: Date, e: Date) => {
      if (s >= wStart && s <= wEnd) {
        total += hoursBetween(s, e);
      }
    };

    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (excludeShiftId && sh._id.toString() === excludeShiftId) continue;
      if (
        getISOWeekYear(sh.startUtc) === y &&
        getISOWeek(sh.startUtc) === w
      ) {
        addHours(sh.startUtc, sh.endUtc);
      }
    }

    if (
      getISOWeekYear(candidate.startUtc) === y &&
      getISOWeek(candidate.startUtc) === w
    ) {
      addHours(candidate.startUtc, candidate.endUtc);
    }

    return total;
  }

  /** Calendar local dates in `tz` that overlap the shift interval. */
  private localDatesTouchingInterval(
    startUtc: Date,
    endUtc: Date,
    tz: string,
  ): string[] {
    const s = zonedWallClock(startUtc, tz).localDate;
    const e = zonedWallClock(new Date(endUtc.getTime() - 1), tz).localDate;
    if (s === e) return [s];
    const out: string[] = [];
    let cur = parseISO(`${s}T12:00:00.000Z`);
    const endAt = parseISO(`${e}T12:00:00.000Z`);
    while (cur.getTime() <= endAt.getTime()) {
      out.push(format(cur, 'yyyy-MM-dd'));
      cur = addDays(cur, 1);
    }
    return out;
  }

  private isNextCalendarDay(a: string, b: string): boolean {
    const next = format(
      addDays(parseISO(`${a}T12:00:00.000Z`), 1),
      'yyyy-MM-dd',
    );
    return next === b;
  }

  private maxConsecutiveRunTouching(
    sortedYmDs: string[],
    candidateDates: Set<string>,
  ): number {
    let best = 0;
    let i = 0;
    while (i < sortedYmDs.length) {
      let j = i;
      while (
        j + 1 < sortedYmDs.length &&
        this.isNextCalendarDay(sortedYmDs[j], sortedYmDs[j + 1])
      ) {
        j += 1;
      }
      const run = sortedYmDs.slice(i, j + 1);
      if (run.some((d) => candidateDates.has(d))) {
        best = Math.max(best, run.length);
      }
      i = j + 1;
    }
    return best;
  }

  private async collectExistingWorkDates(
    userId: string,
    anchorTz: string,
    excludeShiftId?: string,
  ): Promise<Set<string>> {
    const dates = new Set<string>();
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (excludeShiftId && sh._id.toString() === excludeShiftId) continue;
      for (const y of this.localDatesTouchingInterval(
        sh.startUtc,
        sh.endUtc,
        anchorTz,
      )) {
        dates.add(y);
      }
    }
    return dates;
  }

  private async hoursScheduledOnLocalDate(
    userId: string,
    dayYmd: string,
    anchorTz: string,
    candidate: ShiftDocument,
    excludeShiftId?: string,
  ): Promise<number> {
    let total = 0;
    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (excludeShiftId && sh._id.toString() === excludeShiftId) continue;
      const touch = this.localDatesTouchingInterval(
        sh.startUtc,
        sh.endUtc,
        anchorTz,
      );
      if (touch.includes(dayYmd)) {
        total += hoursBetween(sh.startUtc, sh.endUtc);
      }
    }
    const cTouch = this.localDatesTouchingInterval(
      candidate.startUtc,
      candidate.endUtc,
      anchorTz,
    );
    if (cTouch.includes(dayYmd)) {
      total += hoursBetween(candidate.startUtc, candidate.endUtc);
    }
    return total;
  }
}
