import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  addHours,
  endOfISOWeek,
  getISOWeek,
  getISOWeekYear,
  startOfISOWeek,
} from 'date-fns';
import { Model } from 'mongoose';
import { ShiftStatus } from '../common/enums/shift-status.enum';
import { Role } from '../common/enums/role.enum';
import { LocationsService } from '../locations/locations.service';
import { User, UserDocument } from '../users/schemas/user.schema';
import { FairnessService } from '../shifts/scheduling/fairness.service';
import { ShiftAssignment, ShiftAssignmentDocument } from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../shifts/schemas/shift.schema';

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly locationsService: LocationsService,
    private readonly fairnessService: FairnessService,
  ) {}

  async adminOverview(weekAnchorUtc: Date = new Date()) {
    const wStart = startOfISOWeek(weekAnchorUtc);
    const wEnd = endOfISOWeek(weekAnchorUtc);
    const weekKey = `${getISOWeekYear(weekAnchorUtc)}-W${String(getISOWeek(weekAnchorUtc)).padStart(2, '0')}`;

    const [staffCount, managerCount, adminCount, inactiveStaff] =
      await Promise.all([
        this.userModel.countDocuments({ role: Role.STAFF, isActive: true }),
        this.userModel.countDocuments({ role: Role.MANAGER, isActive: true }),
        this.userModel.countDocuments({ role: Role.ADMIN, isActive: true }),
        this.userModel.countDocuments({ role: Role.STAFF, isActive: false }),
      ]);

    const locations = await this.locationsService.listAllAdmin();

    const shiftsThisWeek = await this.shiftModel
      .find({
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();

    let published = 0;
    let draft = 0;
    let requiredSlots = 0;
    for (const s of shiftsThisWeek) {
      requiredSlots += s.headcount;
      if (s.status === ShiftStatus.PUBLISHED) published += 1;
      else draft += 1;
    }

    const shiftIds = shiftsThisWeek.map((s) => s._id);
    const filledSlots =
      shiftIds.length === 0
        ? 0
        : await this.assignModel.countDocuments({
            shiftId: { $in: shiftIds },
          });

    const now = new Date();
    const horizon = addHours(now, 72);
    const upcomingShifts = await this.shiftModel.countDocuments({
      startUtc: { $gte: now, $lte: horizon },
    });

    const upcomingIds = await this.shiftModel
      .find({
        startUtc: { $gte: now, $lte: horizon },
      })
      .distinct('_id')
      .exec();

    const upcomingAssignments =
      upcomingIds.length === 0
        ? 0
        : await this.assignModel.countDocuments({
            shiftId: { $in: upcomingIds },
          });

    const staffByHours = (
      await this.fairnessService.weeklyLoadGlobal(weekAnchorUtc)
    ).slice(0, 20);

    const staffedThisWeek = staffByHours.filter((r) => r.shiftCount > 0).length;

    return {
      generatedAt: now.toISOString(),
      weekAnchorUtc: weekAnchorUtc.toISOString(),
      weekKey,
      weekRange: { startUtc: wStart.toISOString(), endUtc: wEnd.toISOString() },
      users: {
        staff: staffCount,
        managers: managerCount,
        admins: adminCount,
        inactiveStaff,
      },
      locations: locations.length,
      shiftsThisWeek: {
        total: shiftsThisWeek.length,
        published,
        draft,
      },
      coverageThisWeek: {
        requiredSlots,
        filledSlots,
        unfilledSlots: Math.max(0, requiredSlots - filledSlots),
      },
      assignmentsThisWeek: filledSlots,
      upcoming72h: {
        shiftCount: upcomingShifts,
        assignmentCount: upcomingAssignments,
      },
      staffActivity: {
        withShiftsThisWeek: staffedThisWeek,
        idleThisWeek: staffCount - staffedThisWeek,
        topByHours: staffByHours,
      },
    };
  }
}
