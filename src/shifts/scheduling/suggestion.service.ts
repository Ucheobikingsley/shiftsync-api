import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { getISOWeek, getISOWeekYear, startOfISOWeek, endOfISOWeek } from 'date-fns';
import { Role } from '../../common/enums/role.enum';
import { StaffProfilesService } from '../../staff-profiles/staff-profiles.service';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { hoursBetween } from '../../common/utils/timezone.util';
import { ShiftAssignment, ShiftAssignmentDocument } from '../schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../schemas/shift.schema';
import { SchedulingValidationService } from './scheduling-validation.service';

export interface SuggestedStaff {
  userId: string;
  name: string;
  hoursThisWeek: number;
  shiftCount: number;
}

@Injectable()
export class SuggestionService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    private readonly staffProfiles: StaffProfilesService,
    private readonly validation: SchedulingValidationService,
  ) {}

  async suggestForShift(shiftId: string): Promise<{
    suggestions: SuggestedStaff[];
    rejected: { userId: string; name: string; reason: string }[];
  }> {
    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');

    const skillId = shift.requiredSkillId.toString();
    const locId = shift.locationId.toString();

    const users = await this.userModel.find({ role: Role.STAFF }).exec();
    const rejected: { userId: string; name: string; reason: string }[] = [];
    const candidates: SuggestedStaff[] = [];

    for (const u of users) {
      const profile = await this.staffProfiles.findByUserId(u._id.toString());
      if (!profile) {
        rejected.push({
          userId: u._id.toString(),
          name: `${u.firstName} ${u.lastName}`,
          reason: 'No staff profile',
        });
        continue;
      }
      if (!profile.skillIds.some((s) => s.toString() === skillId)) {
        rejected.push({
          userId: u._id.toString(),
          name: `${u.firstName} ${u.lastName}`,
          reason: 'Skill mismatch',
        });
        continue;
      }
      if (!profile.certifiedLocationIds.some((l) => l.toString() === locId)) {
        rejected.push({
          userId: u._id.toString(),
          name: `${u.firstName} ${u.lastName}`,
          reason: 'Not certified for this location',
        });
        continue;
      }

      const v = await this.validation.validateAssignment(shift, u._id.toString());
      if (!v.ok) {
        rejected.push({
          userId: u._id.toString(),
          name: `${u.firstName} ${u.lastName}`,
          reason: v.message ?? 'Constraint violation',
        });
        continue;
      }

      const { hours, count } = await this.weekStats(
        u._id.toString(),
        shift.startUtc,
      );
      candidates.push({
        userId: u._id.toString(),
        name: `${u.firstName} ${u.lastName}`,
        hoursThisWeek: hours,
        shiftCount: count,
      });
    }

    candidates.sort((a, b) => {
      if (a.hoursThisWeek !== b.hoursThisWeek) {
        return a.hoursThisWeek - b.hoursThisWeek;
      }
      return a.shiftCount - b.shiftCount;
    });

    return { suggestions: candidates, rejected };
  }

  private async weekStats(
    userId: string,
    anchor: Date,
  ): Promise<{ hours: number; count: number }> {
    const wStart = startOfISOWeek(anchor);
    const wEnd = endOfISOWeek(anchor);
    const y = getISOWeekYear(anchor);
    const w = getISOWeek(anchor);

    const assigns = await this.assignModel
      .find({ userId: new Types.ObjectId(userId) })
      .populate<{ shiftId: ShiftDocument }>('shiftId')
      .exec();

    let hours = 0;
    let count = 0;
    for (const a of assigns) {
      const sh = a.shiftId as unknown as ShiftDocument;
      if (!sh?.startUtc) continue;
      if (getISOWeekYear(sh.startUtc) !== y || getISOWeek(sh.startUtc) !== w)
        continue;
      if (sh.startUtc >= wStart && sh.startUtc <= wEnd) {
        hours += hoursBetween(sh.startUtc, sh.endUtc);
        count += 1;
      }
    }
    return { hours, count };
  }
}
