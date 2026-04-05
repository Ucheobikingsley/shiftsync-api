import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import {
  endOfISOWeek,
  getISOWeek,
  getISOWeekYear,
  startOfISOWeek,
} from 'date-fns';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { ShiftStatus } from '../common/enums/shift-status.enum';
import { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { LocationsService } from '../locations/locations.service';
import { UsersService } from '../users/users.service';
import { AssignShiftDto } from './dto/assign-shift.dto';
import { CreateShiftDto } from './dto/create-shift.dto';
import { PublishWeekDto } from './dto/publish-week.dto';
import { UpdateShiftDto } from './dto/update-shift.dto';
import {
  ComplianceOverrideLog,
  ComplianceOverrideLogDocument,
} from './schemas/compliance-override-log.schema';
import {
  ShiftAssignment,
  ShiftAssignmentDocument,
} from './schemas/shift-assignment.schema';
import { AuditActions, AuditEntityTypes } from '../audit/audit.constants';
import { AuditLogService } from '../audit/audit-log.service';
import { CoverageService } from '../coverage/coverage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Shift, ShiftDocument } from './schemas/shift.schema';
import { SchedulingValidationService } from './scheduling/scheduling-validation.service';
import { wallDateTimeInZoneToUtc } from '../common/utils/timezone.util';
import { SchedulingLocksService } from '../scheduling-locks/scheduling-locks.service';

function isoWeekKey(d: Date): string {
  return `${getISOWeekYear(d)}-W${String(getISOWeek(d)).padStart(2, '0')}`;
}

@Injectable()
export class ShiftsService {
  constructor(
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(ComplianceOverrideLog.name)
    private readonly complianceLogModel: Model<ComplianceOverrideLogDocument>,
    private readonly locationsService: LocationsService,
    private readonly validation: SchedulingValidationService,
    private readonly schedulingLocks: SchedulingLocksService,
    private readonly usersService: UsersService,
    private readonly config: ConfigService,
    @Inject(forwardRef(() => CoverageService))
    private readonly coverageService: CoverageService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditLogService,
  ) {}

  private async shiftSnapshot(
    shift: ShiftDocument,
    assigns: ShiftAssignmentDocument[],
  ): Promise<Record<string, unknown>> {
    const pub = await this.toPublic(shift, assigns);
    return JSON.parse(JSON.stringify(pub)) as Record<string, unknown>;
  }

  private cutoffHours(): number {
    return Number(this.config.get('SCHEDULE_EDIT_CUTOFF_HOURS') ?? 48);
  }

  private canEditShift(actor: JwtPayload, shift: ShiftDocument): boolean {
    if (shift.status !== ShiftStatus.PUBLISHED) return true;
    if (actor.role === Role.ADMIN) return true;
    const msBeforeStart = shift.startUtc.getTime() - Date.now();
    const msCutoff = this.cutoffHours() * 3600 * 1000;
    return msBeforeStart > msCutoff;
  }

  async create(dto: CreateShiftDto, actor: JwtPayload) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    await this.locationsService.assertCanAccessLocation(actor, dto.locationId);
    const loc = await this.locationsService.requireById(dto.locationId);
    const locationTz = loc.timeZone;
    if (
      dto.targetLocationTimeZone &&
      dto.targetLocationTimeZone !== locationTz
    ) {
      throw new BadRequestException(
        `targetLocationTimeZone (${dto.targetLocationTimeZone}) does not match this location (${locationTz}).`,
      );
    }
    let start: Date;
    let end: Date;
    try {
      start = wallDateTimeInZoneToUtc(dto.shiftDate, dto.startTime, locationTz);
      end = wallDateTimeInZoneToUtc(dto.shiftDate, dto.endTime, locationTz);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Invalid shift date or time',
      );
    }
    if (!(end > start)) {
      throw new BadRequestException(
        'endTime must be after startTime on the same calendar day',
      );
    }
    const shift = await this.shiftModel.create({
      locationId: new Types.ObjectId(dto.locationId),
      requiredSkillId: new Types.ObjectId(dto.requiredSkillId),
      startUtc: start,
      endUtc: end,
      headcount: dto.headcount,
      status: ShiftStatus.DRAFT,
      version: 0,
    });
    const created = await this.toPublic(shift, []);
    void this.audit.append({
      actor,
      action: AuditActions.SHIFT_CREATE,
      entityType: AuditEntityTypes.SHIFT,
      entityId: shift._id.toString(),
      locationId: dto.locationId,
      relatedShiftId: shift._id.toString(),
      before: null,
      after: JSON.parse(JSON.stringify(created)) as Record<string, unknown>,
    });
    return created;
  }

  async list(
    actor: JwtPayload,
    query: { locationId?: string; from?: string; to?: string },
  ) {
    const filter: Record<string, unknown> = {};
    if (query.locationId) {
      await this.locationsService.assertCanAccessLocation(
        actor,
        query.locationId,
      );
      filter.locationId = new Types.ObjectId(query.locationId);
    } else {
      const locs = await this.locationsService.listAccessible(actor);
      filter.locationId = { $in: locs.map((l) => l._id) };
    }
    if (query.from || query.to) {
      filter.startUtc = {};
      if (query.from)
        (filter.startUtc as Record<string, Date>).$gte = new Date(query.from);
      if (query.to)
        (filter.startUtc as Record<string, Date>).$lte = new Date(query.to);
    }

    if (actor.role === Role.STAFF) {
      const assigns = await this.assignModel
        .find({ userId: new Types.ObjectId(actor.sub) })
        .distinct('shiftId');
      filter._id = { $in: assigns };
    }

    const shifts = await this.shiftModel
      .find(filter)
      .sort({ startUtc: 1 })
      .exec();

    const out = [];
    for (const s of shifts) {
      const assigns = await this.assignModel.find({ shiftId: s._id }).exec();
      out.push(await this.toPublic(s, assigns));
    }
    return out;
  }

  async getOne(actor: JwtPayload, id: string) {
    const shift = await this.shiftModel.findById(id).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    if (actor.role === Role.STAFF) {
      const a = await this.assignModel
        .findOne({
          shiftId: shift._id,
          userId: new Types.ObjectId(actor.sub),
        })
        .exec();
      if (!a) throw new ForbiddenException('Not assigned to this shift');
    }
    const assigns = await this.assignModel.find({ shiftId: shift._id }).exec();
    return this.toPublic(shift, assigns);
  }

  async update(actor: JwtPayload, id: string, dto: UpdateShiftDto) {
    const shift = await this.shiftModel.findById(id).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    const statusBefore = shift.status;
    const startBeforeMs = shift.startUtc.getTime();
    const endBeforeMs = shift.endUtc.getTime();
    const locBefore = shift.locationId.toString();
    const skillBefore = shift.requiredSkillId.toString();
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    if (!this.canEditShift(actor, shift)) {
      throw new ForbiddenException(
        `Published shifts cannot be edited within ${this.cutoffHours()} hours of start (contact an admin for emergencies).`,
      );
    }
    if (shift.version !== dto.version) {
      throw new ConflictException(
        'Schedule was updated by another manager; refresh and try again.',
      );
    }
    const assignsBeforeAudit = await this.assignModel
      .find({ shiftId: shift._id })
      .exec();
    const auditBefore = await this.shiftSnapshot(shift, assignsBeforeAudit);
    if (dto.locationId) {
      await this.locationsService.assertCanAccessLocation(
        actor,
        dto.locationId,
      );
      shift.locationId = new Types.ObjectId(dto.locationId);
    }
    if (dto.requiredSkillId) {
      shift.requiredSkillId = new Types.ObjectId(dto.requiredSkillId);
    }
    const wallUpdate =
      dto.shiftDate != null ||
      dto.startTime != null ||
      dto.endTime != null;
    if (wallUpdate) {
      if (!dto.shiftDate || !dto.startTime || !dto.endTime) {
        throw new BadRequestException(
          'shiftDate, startTime, and endTime are required together when updating shift times.',
        );
      }
      const loc = await this.locationsService.requireById(
        shift.locationId.toString(),
      );
      const locationTz = loc.timeZone;
      if (
        dto.targetLocationTimeZone &&
        dto.targetLocationTimeZone !== locationTz
      ) {
        throw new BadRequestException(
          `targetLocationTimeZone (${dto.targetLocationTimeZone}) does not match this location (${locationTz}).`,
        );
      }
      try {
        shift.startUtc = wallDateTimeInZoneToUtc(
          dto.shiftDate,
          dto.startTime,
          locationTz,
        );
        shift.endUtc = wallDateTimeInZoneToUtc(
          dto.shiftDate,
          dto.endTime,
          locationTz,
        );
      } catch (e) {
        throw new BadRequestException(
          e instanceof Error ? e.message : 'Invalid shift date or time',
        );
      }
    }
    if (dto.headcount != null) {
      const assigned = await this.assignModel.countDocuments({
        shiftId: shift._id,
      });
      if (dto.headcount < assigned) {
        throw new BadRequestException(
          'Headcount cannot be lower than the number of assigned staff. Unassign someone first.',
        );
      }
      shift.headcount = dto.headcount;
    }
    if (!(shift.endUtc > shift.startUtc)) {
      throw new BadRequestException('endUtc must be after startUtc');
    }

    if (dto.status !== undefined) {
      if (dto.status === ShiftStatus.PUBLISHED) {
        if (shift.status !== ShiftStatus.PUBLISHED) {
          const n = await this.assignModel.countDocuments({
            shiftId: shift._id,
          });
          if (n < shift.headcount) {
            throw new BadRequestException(
              'Assign every seat (meet headcount) before publishing this shift.',
            );
          }
          shift.status = ShiftStatus.PUBLISHED;
          shift.publishedAt = new Date();
          shift.weekKey = isoWeekKey(shift.startUtc);
        }
      } else if (dto.status === ShiftStatus.DRAFT) {
        if (shift.status !== ShiftStatus.DRAFT) {
          shift.status = ShiftStatus.DRAFT;
          shift.publishedAt = undefined;
          shift.weekKey = undefined;
        }
      }
    }

    const assigns = await this.assignModel.find({ shiftId: shift._id }).exec();
    const excludeId = shift._id.toString();
    for (const a of assigns) {
      const v = await this.validation.validateAssignment(
        shift,
        a.userId.toString(),
        { excludeShiftId: excludeId },
      );
      if (!v.ok) {
        throw new BadRequestException(
          `Update would break assignment for a staff member: ${v.message}`,
        );
      }
    }

    shift.version += 1;
    await shift.save();

    await this.coverageService.cancelPendingForShift(
      shift._id.toString(),
      'This shift was edited by a manager; pending swap and pool requests were cancelled.',
    );

    const publishedNow = shift.status === ShiftStatus.PUBLISHED;
    const becamePublished =
      statusBefore !== ShiftStatus.PUBLISHED && publishedNow;
    const detailChanged =
      startBeforeMs !== shift.startUtc.getTime() ||
      endBeforeMs !== shift.endUtc.getTime() ||
      locBefore !== shift.locationId.toString() ||
      skillBefore !== shift.requiredSkillId.toString();

    if (assigns.length > 0 && publishedNow) {
      const sid = shift._id.toString();
      if (becamePublished) {
        for (const a of assigns) {
          void this.notifications.notify({
            userId: a.userId.toString(),
            preferenceType: 'schedule_published',
            kind: 'schedule.shift_published',
            title: 'Shift published',
            body: 'A shift you are assigned to is now published. Review it on the schedule.',
            shiftId: sid,
            actionHref: '/schedule',
            dedupeKey: `pub:${sid}:${a.userId.toString()}`,
          });
        }
      } else if (detailChanged) {
        for (const a of assigns) {
          void this.notifications.notify({
            userId: a.userId.toString(),
            preferenceType: 'shift_updated',
            kind: 'shift.updated',
            title: 'Shift updated',
            body: 'Time, location, or role changed for a shift you are on. Open the schedule for details.',
            shiftId: sid,
            actionHref: '/schedule',
            dedupeKey: `upd:${sid}:${shift.version}:${a.userId.toString()}`,
          });
        }
      }
    }

    const finalAssigns = await this.assignModel
      .find({ shiftId: shift._id })
      .exec();
    const auditAfter = await this.shiftSnapshot(shift, finalAssigns);
    void this.audit.append({
      actor,
      action: AuditActions.SHIFT_UPDATE,
      entityType: AuditEntityTypes.SHIFT,
      entityId: shift._id.toString(),
      locationId: shift.locationId.toString(),
      relatedShiftId: shift._id.toString(),
      before: auditBefore,
      after: auditAfter,
    });

    return this.toPublic(shift, finalAssigns);
  }

  async remove(actor: JwtPayload, id: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const shift = await this.shiftModel.findById(id).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    if (!this.canEditShift(actor, shift)) {
      throw new ForbiddenException(
        `Cannot delete a published shift within ${this.cutoffHours()} hours of start (contact an admin for emergencies).`,
      );
    }
    const assignsDel = await this.assignModel.find({ shiftId: shift._id }).exec();
    const auditBeforeDel = await this.shiftSnapshot(shift, assignsDel);
    const locId = shift.locationId.toString();
    const sid = shift._id.toString();
    await this.assignModel.deleteMany({ shiftId: shift._id });
    await this.coverageService.cancelPendingForShift(
      shift._id.toString(),
      'This shift was deleted by a manager.',
    );
    await shift.deleteOne();
    void this.audit.append({
      actor,
      action: AuditActions.SHIFT_DELETE,
      entityType: AuditEntityTypes.SHIFT,
      entityId: sid,
      locationId: locId,
      relatedShiftId: sid,
      before: auditBeforeDel,
      after: null,
    });
    return { ok: true };
  }

  async assign(actor: JwtPayload, shiftId: string, dto: AssignShiftDto) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    if (!this.canEditShift(actor, shift)) {
      throw new ForbiddenException(
        `Assignments are locked within ${this.cutoffHours()} hours of a published shift.`,
      );
    }

    const existing = await this.assignModel.countDocuments({
      shiftId: shift._id,
    });
    if (existing >= shift.headcount) {
      throw new BadRequestException('Shift headcount is already filled');
    }

    const dup = await this.assignModel.findOne({
      shiftId: shift._id,
      userId: new Types.ObjectId(dto.userId),
    });
    if (dup) {
      throw new ConflictException('Staff member is already on this shift');
    }

    const assignsBeforeAssign = await this.assignModel
      .find({ shiftId: shift._id })
      .exec();
    const auditBeforeAssign = await this.shiftSnapshot(shift, assignsBeforeAssign);

    const v = await this.validation.validateAssignment(shift, dto.userId, {
      complianceOverrideReason: dto.complianceOverrideReason,
    });
    if (!v.ok) {
      throw new BadRequestException(v.message);
    }

    await this.schedulingLocks.assertLockForAssign(
      actor,
      dto.userId,
      shiftId,
      dto.schedulingLockId,
    );

    await this.assignModel.create({
      shiftId: shift._id,
      userId: new Types.ObjectId(dto.userId),
    });

    const reason = dto.complianceOverrideReason?.trim();
    if (reason && (v.metrics?.consecutiveWorkingDays ?? 0) >= 7) {
      await this.complianceLogModel.create({
        shiftId: shift._id,
        assigneeUserId: new Types.ObjectId(dto.userId),
        managerUserId: new Types.ObjectId(actor.sub),
        ruleCode: 'CONSECUTIVE_DAY_7',
        reason,
      });
    }

    const assigns = await this.assignModel.find({ shiftId: shift._id }).exec();

    const startLabel = shift.startUtc.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    void this.notifications.notify({
      userId: dto.userId,
      preferenceType: 'shift_assigned',
      kind: 'shift.assigned',
      title: 'New shift assigned',
      body: `You were assigned to a shift starting ${startLabel}.`,
      shiftId: shift._id.toString(),
      actionHref: '/schedule',
      dedupeKey: `assign:${shift._id.toString()}:${dto.userId}`,
    });

    if (v.warnings?.length) {
      const assignee = await this.usersService.findById(dto.userId);
      const nm = assignee
        ? `${assignee.firstName} ${assignee.lastName}`.trim()
        : dto.userId;
      const dayKey = shift.startUtc.toISOString().slice(0, 10);
      void this.notifications.notifyManagersCompliance(
        shift.locationId.toString(),
        'Scheduling compliance warning',
        `${nm}: ${v.warnings.join(' ')}`,
        shift._id.toString(),
        `compliance:${shift._id.toString()}:${dto.userId}:${dayKey}`,
      );
    }

    const auditAfterAssign = await this.shiftSnapshot(shift, assigns);
    void this.audit.append({
      actor,
      action: AuditActions.SHIFT_ASSIGN,
      entityType: AuditEntityTypes.SHIFT,
      entityId: shift._id.toString(),
      locationId: shift.locationId.toString(),
      relatedShiftId: shift._id.toString(),
      before: auditBeforeAssign,
      after: auditAfterAssign,
      metadata: { assignedUserId: dto.userId },
    });

    return {
      shift: await this.toPublic(shift, assigns),
      warnings: v.warnings,
      compliance: v.metrics,
    };
  }

  async previewAssignment(
    actor: JwtPayload,
    shiftId: string,
    userId: string,
  ) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    if (!userId) {
      throw new BadRequestException('userId query parameter is required');
    }
    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    return this.validation.validateAssignment(shift, userId);
  }

  async unassign(actor: JwtPayload, shiftId: string, userId: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');
    await this.locationsService.assertCanAccessLocation(
      actor,
      shift.locationId.toString(),
    );
    if (!this.canEditShift(actor, shift)) {
      throw new ForbiddenException(
        `Assignments are locked within ${this.cutoffHours()} hours of a published shift.`,
      );
    }
    const assignsBeforeUn = await this.assignModel
      .find({ shiftId: shift._id })
      .exec();
    const auditBeforeUn = await this.shiftSnapshot(shift, assignsBeforeUn);
    await this.assignModel.findOneAndDelete({
      shiftId: shift._id,
      userId: new Types.ObjectId(userId),
    });
    const assigns = await this.assignModel.find({ shiftId: shift._id }).exec();
    const auditAfterUn = await this.shiftSnapshot(shift, assigns);
    void this.audit.append({
      actor,
      action: AuditActions.SHIFT_UNASSIGN,
      entityType: AuditEntityTypes.SHIFT,
      entityId: shift._id.toString(),
      locationId: shift.locationId.toString(),
      relatedShiftId: shift._id.toString(),
      before: auditBeforeUn,
      after: auditAfterUn,
      metadata: { unassignedUserId: userId },
    });
    return this.toPublic(shift, assigns);
  }

  async publishWeek(actor: JwtPayload, dto: PublishWeekDto) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    await this.locationsService.assertCanAccessLocation(actor, dto.locationId);
    const anchor = new Date(dto.weekAnchorUtc);
    const wStart = startOfISOWeek(anchor);
    const wEnd = endOfISOWeek(anchor);
    const wk = isoWeekKey(anchor);

    const draftBefore = await this.shiftModel
      .find({
        locationId: new Types.ObjectId(dto.locationId),
        status: ShiftStatus.DRAFT,
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();
    const beforeById = new Map<string, Record<string, unknown>>();
    for (const s of draftBefore) {
      const asg = await this.assignModel.find({ shiftId: s._id }).exec();
      beforeById.set(s._id.toString(), await this.shiftSnapshot(s, asg));
    }

    const res = await this.shiftModel.updateMany(
      {
        locationId: new Types.ObjectId(dto.locationId),
        status: ShiftStatus.DRAFT,
        startUtc: { $gte: wStart, $lte: wEnd },
      },
      {
        $set: {
          status: ShiftStatus.PUBLISHED,
          publishedAt: new Date(),
          weekKey: wk,
        },
      },
    );

    for (const [sid, beforeSnap] of beforeById) {
      const updated = await this.shiftModel.findById(sid).exec();
      if (!updated) continue;
      const asgAfter = await this.assignModel.find({ shiftId: updated._id }).exec();
      const afterSnap = await this.shiftSnapshot(updated, asgAfter);
      void this.audit.append({
        actor,
        action: AuditActions.SHIFT_PUBLISH_WEEK,
        entityType: AuditEntityTypes.SHIFT,
        entityId: sid,
        locationId: dto.locationId,
        relatedShiftId: sid,
        before: beforeSnap,
        after: afterSnap,
        metadata: { weekKey: wk },
      });
    }

    const publishedShifts = await this.shiftModel
      .find({
        locationId: new Types.ObjectId(dto.locationId),
        status: ShiftStatus.PUBLISHED,
        weekKey: wk,
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();

    for (const s of publishedShifts) {
      const assigns = await this.assignModel.find({ shiftId: s._id }).exec();
      for (const a of assigns) {
        void this.notifications.notify({
          userId: a.userId.toString(),
          preferenceType: 'schedule_published',
          kind: 'schedule.week_published',
          title: 'Schedule published',
          body: `Week ${wk} for your location is now published. Review your shifts on the schedule.`,
          shiftId: s._id.toString(),
          actionHref: '/schedule',
          dedupeKey: `weekpub:${wk}:${a.userId.toString()}:${s._id.toString()}`,
        });
      }
    }

    return { modifiedCount: res.modifiedCount, weekKey: wk };
  }

  async unpublishWeek(actor: JwtPayload, dto: PublishWeekDto) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    await this.locationsService.assertCanAccessLocation(actor, dto.locationId);
    const anchor = new Date(dto.weekAnchorUtc);
    const wStart = startOfISOWeek(anchor);
    const wEnd = endOfISOWeek(anchor);

    const shifts = await this.shiftModel
      .find({
        locationId: new Types.ObjectId(dto.locationId),
        status: ShiftStatus.PUBLISHED,
        startUtc: { $gte: wStart, $lte: wEnd },
      })
      .exec();

    let n = 0;
    for (const s of shifts) {
      if (this.canEditShift(actor, s)) {
        const asgBefore = await this.assignModel.find({ shiftId: s._id }).exec();
        const beforeSnap = await this.shiftSnapshot(s, asgBefore);
        s.status = ShiftStatus.DRAFT;
        s.publishedAt = undefined;
        s.weekKey = undefined;
        await s.save();
        const reloaded = await this.shiftModel.findById(s._id).exec();
        if (reloaded) {
          const asgAfter = await this.assignModel
            .find({ shiftId: reloaded._id })
            .exec();
          const afterSnap = await this.shiftSnapshot(reloaded, asgAfter);
          void this.audit.append({
            actor,
            action: AuditActions.SHIFT_UNPUBLISH_WEEK,
            entityType: AuditEntityTypes.SHIFT,
            entityId: s._id.toString(),
            locationId: dto.locationId,
            relatedShiftId: s._id.toString(),
            before: beforeSnap,
            after: afterSnap,
            metadata: { weekAnchorUtc: dto.weekAnchorUtc },
          });
        }
        n++;
      }
    }
    return { unpublishedCount: n };
  }

  async getShiftAuditHistory(
    actor: JwtPayload,
    shiftId: string,
    opts: { limit?: number; offset?: number },
  ) {
    await this.getOne(actor, shiftId);
    return this.audit.listForShift(
      shiftId,
      opts.limit ?? 50,
      opts.offset ?? 0,
    );
  }

  private async toPublic(
    shift: ShiftDocument,
    assigns: ShiftAssignmentDocument[],
  ) {
    const users = await Promise.all(
      assigns.map((a) => this.usersService.findById(a.userId.toString())),
    );
    return {
      id: shift._id.toString(),
      locationId: shift.locationId.toString(),
      requiredSkillId: shift.requiredSkillId.toString(),
      startUtc: shift.startUtc.toISOString(),
      endUtc: shift.endUtc.toISOString(),
      headcount: shift.headcount,
      status: shift.status,
      publishedAt: shift.publishedAt?.toISOString(),
      weekKey: shift.weekKey,
      version: shift.version,
      assignments: assigns.map((a, i) => ({
        userId: a.userId.toString(),
        name: users[i]
          ? `${users[i].firstName} ${users[i].lastName}`
          : a.userId.toString(),
      })),
    };
  }
}
