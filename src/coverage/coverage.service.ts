import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { subHours } from 'date-fns';
import { Role } from '../common/enums/role.enum';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { LocationsService } from '../locations/locations.service';
import { SkillsService } from '../skills/skills.service';
import { StaffProfilesService } from '../staff-profiles/staff-profiles.service';
import { UsersService } from '../users/users.service';
import { User, UserDocument } from '../users/schemas/user.schema';
import { SchedulingValidationService } from '../shifts/scheduling/scheduling-validation.service';
import { ShiftAssignment, ShiftAssignmentDocument } from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftDocument } from '../shifts/schemas/shift.schema';
import { CoverageStatus } from './enums/coverage-status.enum';
import { CoverageType } from './enums/coverage-type.enum';
import { AuditActions, AuditEntityTypes } from '../audit/audit.constants';
import { AuditLogService } from '../audit/audit-log.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CoverageRequest, CoverageRequestDocument } from './schemas/coverage-request.schema';

const MAX_OPEN_REQUESTS_PER_INITIATOR = 3;
const EXPIRE_HOURS_BEFORE_SHIFT_START = 24;
const OPEN_STATUSES: CoverageStatus[] = [
  CoverageStatus.PENDING,
  CoverageStatus.ACCEPTED,
  CoverageStatus.APPROVED,
];

const NOTIF = {
  SWAP_REQUEST: 'coverage.swap.request',
  SWAP_ACCEPTED: 'coverage.swap.accepted',
  SWAP_DECLINED: 'coverage.swap.declined',
  DROP_OPEN: 'coverage.drop.open',
  DROP_CLAIMED: 'coverage.drop.claimed',
  APPROVED: 'coverage.approved',
  REJECTED: 'coverage.rejected',
  CANCELLED: 'coverage.cancelled',
  EXPIRED: 'coverage.expired',
  SHIFT_MODIFIED: 'coverage.shift.modified',
} as const;

@Injectable()
export class CoverageService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(CoverageRequest.name)
    private readonly requestModel: Model<CoverageRequestDocument>,
    @InjectModel(Shift.name) private readonly shiftModel: Model<ShiftDocument>,
    @InjectModel(ShiftAssignment.name)
    private readonly assignModel: Model<ShiftAssignmentDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly validation: SchedulingValidationService,
    private readonly staffProfiles: StaffProfilesService,
    private readonly usersService: UsersService,
    private readonly notifications: NotificationsService,
    private readonly locationsService: LocationsService,
    private readonly skillsService: SkillsService,
    private readonly audit: AuditLogService,
  ) {}

  private coverageReqSnapshot(r: CoverageRequestDocument): Record<string, unknown> {
    return JSON.parse(
      JSON.stringify({
        id: r._id.toString(),
        type: r.type,
        status: r.status,
        shiftId: r.shiftId.toString(),
        initiatorUserId: r.initiatorUserId.toString(),
        targetUserId: r.targetUserId?.toString(),
        claimUserId: r.claimUserId?.toString(),
        message: r.message,
        cancelReason: r.cancelReason,
        expiresAt: r.expiresAt?.toISOString?.(),
        approvedAt: r.approvedAt?.toISOString?.(),
        completedAt: r.completedAt?.toISOString?.(),
      }),
    ) as Record<string, unknown>;
  }

  private async shiftAssignmentUserIds(shiftOid: Types.ObjectId): Promise<string[]> {
    const assigns = await this.assignModel.find({ shiftId: shiftOid }).exec();
    return assigns.map((a) => a.userId.toString());
  }

  private expiresAtForShift(shiftStart: Date): Date {
    return subHours(shiftStart, EXPIRE_HOURS_BEFORE_SHIFT_START);
  }

  private async countOpenAsInitiator(userId: string): Promise<number> {
    return this.requestModel.countDocuments({
      initiatorUserId: new Types.ObjectId(userId),
      status: { $in: OPEN_STATUSES },
    });
  }

  private async assertUnderOpenCap(initiatorId: string) {
    const n = await this.countOpenAsInitiator(initiatorId);
    if (n >= MAX_OPEN_REQUESTS_PER_INITIATOR) {
      throw new BadRequestException(
        `You already have ${MAX_OPEN_REQUESTS_PER_INITIATOR} open coverage requests (swap/drop or awaiting approval).`,
      );
    }
  }

  private async assertNoOpenRequestOnShift(
    shiftId: string,
    initiatorId: string,
  ) {
    const dup = await this.requestModel.findOne({
      shiftId: new Types.ObjectId(shiftId),
      initiatorUserId: new Types.ObjectId(initiatorId),
      status: { $in: OPEN_STATUSES },
    });
    if (dup) {
      throw new BadRequestException(
        'You already have an open coverage request for this shift.',
      );
    }
  }

  private displayName(user: UserDocument): string {
    return `${user.firstName} ${user.lastName}`.trim();
  }

  async createSwap(actor: JwtPayload, shiftId: string, targetUserId: string, message?: string) {
    if (actor.role !== Role.STAFF) {
      throw new ForbiddenException('Only staff can request a swap');
    }
    if (actor.sub === targetUserId) {
      throw new BadRequestException('Cannot swap with yourself');
    }

    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');

    const assign = await this.assignModel
      .findOne({
        shiftId: shift._id,
        userId: new Types.ObjectId(actor.sub),
      })
      .exec();
    if (!assign) {
      throw new ForbiddenException('You are not assigned to this shift');
    }

    const target = await this.usersService.findById(targetUserId);
    if (!target || target.role !== Role.STAFF) {
      throw new BadRequestException('Target must be an active staff user');
    }

    await this.assertUnderOpenCap(actor.sub);
    await this.assertNoOpenRequestOnShift(shiftId, actor.sub);

    const expiresAt = this.expiresAtForShift(shift.startUtc);
    if (new Date() >= expiresAt) {
      throw new BadRequestException(
        `Coverage requests must be submitted more than ${EXPIRE_HOURS_BEFORE_SHIFT_START} hours before the shift starts.`,
      );
    }

    const req = await this.requestModel.create({
      type: CoverageType.SWAP,
      status: CoverageStatus.PENDING,
      shiftId: shift._id,
      initiatorUserId: new Types.ObjectId(actor.sub),
      targetUserId: new Types.ObjectId(targetUserId),
      message,
      expiresAt,
    });

    const initiator = await this.usersService.findById(actor.sub);
    const iname = initiator ? this.displayName(initiator) : 'A colleague';
    await this.notifications.create(
      targetUserId,
      NOTIF.SWAP_REQUEST,
      'Shift swap request',
      `${iname} asked you to take their shift. Open Coverage to accept or decline.`,
      req._id.toString(),
      {
        shiftId: shift._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `swapreq:${req._id}:${targetUserId}`,
      },
    );
    await this.notifications.notifyManagersForLocation(
      shift.locationId.toString(),
      {
        kind: NOTIF.SWAP_REQUEST,
        title: 'Swap requested',
        body: `${iname} requested a swap with ${this.displayName(target)} (pending acceptance).`,
        coverageRequestId: req._id.toString(),
        shiftId: shift._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `mgr:${NOTIF.SWAP_REQUEST}:${req._id}`,
      },
    );

    void this.audit.append({
      actor,
      action: AuditActions.COVERAGE_SWAP_REQUEST,
      entityType: AuditEntityTypes.COVERAGE_REQUEST,
      entityId: req._id.toString(),
      locationId: shift.locationId.toString(),
      relatedShiftId: shift._id.toString(),
      before: null,
      after: this.coverageReqSnapshot(req),
    });

    return this.toPublic(req);
  }

  async createDrop(actor: JwtPayload, shiftId: string, message?: string) {
    if (actor.role !== Role.STAFF) {
      throw new ForbiddenException('Only staff can offer a shift to the pool');
    }

    const shift = await this.shiftModel.findById(shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');

    const assign = await this.assignModel
      .findOne({
        shiftId: shift._id,
        userId: new Types.ObjectId(actor.sub),
      })
      .exec();
    if (!assign) {
      throw new ForbiddenException('You are not assigned to this shift');
    }

    await this.assertUnderOpenCap(actor.sub);
    await this.assertNoOpenRequestOnShift(shiftId, actor.sub);

    const expiresAt = this.expiresAtForShift(shift.startUtc);
    if (new Date() >= expiresAt) {
      throw new BadRequestException(
        `Drop offers must be made more than ${EXPIRE_HOURS_BEFORE_SHIFT_START} hours before the shift starts.`,
      );
    }

    const req = await this.requestModel.create({
      type: CoverageType.DROP,
      status: CoverageStatus.PENDING,
      shiftId: shift._id,
      initiatorUserId: new Types.ObjectId(actor.sub),
      message,
      expiresAt,
    });

    const initiator = await this.usersService.findById(actor.sub);
    const iname = initiator ? this.displayName(initiator) : 'A colleague';
    await this.notifications.notifyManagersForLocation(
      shift.locationId.toString(),
      {
        kind: NOTIF.DROP_OPEN,
        title: 'Shift offered to pool',
        body: `${iname} offered a shift to the coverage pool (awaiting pickup).`,
        coverageRequestId: req._id.toString(),
        shiftId: shift._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `mgr:${NOTIF.DROP_OPEN}:${req._id}`,
      },
    );

    void this.audit.append({
      actor,
      action: AuditActions.COVERAGE_DROP_OFFER,
      entityType: AuditEntityTypes.COVERAGE_REQUEST,
      entityId: req._id.toString(),
      locationId: shift.locationId.toString(),
      relatedShiftId: shift._id.toString(),
      before: null,
      after: this.coverageReqSnapshot(req),
    });

    return this.toPublic(req);
  }

  async acceptSwap(actor: JwtPayload, requestId: string) {
    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.type !== CoverageType.SWAP) {
      throw new BadRequestException('Not a swap request');
    }
    if (req.status !== CoverageStatus.PENDING) {
      throw new BadRequestException('This request is no longer waiting for acceptance');
    }
    if (req.targetUserId?.toString() !== actor.sub) {
      throw new ForbiddenException('Only the invited colleague can accept');
    }

    const shift = await this.shiftModel.findById(req.shiftId).exec();
    const beforeSwap = this.coverageReqSnapshot(req);
    req.status = CoverageStatus.ACCEPTED;
    await req.save();
    const reqAfterSwap = await this.requestModel.findById(requestId).exec();
    if (reqAfterSwap && shift) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_SWAP_ACCEPT,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: req._id.toString(),
        locationId: shift.locationId.toString(),
        relatedShiftId: req.shiftId.toString(),
        before: beforeSwap,
        after: this.coverageReqSnapshot(reqAfterSwap),
      });
    }

    const initiator = await this.usersService.findById(req.initiatorUserId.toString());
    const target = await this.usersService.findById(actor.sub);

    await this.notifications.create(
      req.initiatorUserId.toString(),
      NOTIF.SWAP_ACCEPTED,
      'Swap accepted',
      `${target ? this.displayName(target) : 'Your colleague'} accepted your swap. A manager must approve.`,
      req._id.toString(),
      {
        shiftId: shift?._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `swapacc:${req._id}:initiator`,
      },
    );
    if (shift) {
      await this.notifications.notifyManagersForLocation(
        shift.locationId.toString(),
        {
          kind: NOTIF.SWAP_ACCEPTED,
          title: 'Swap ready for approval',
          body: `A swap is ready for your approval (shift ${shift._id}).`,
          coverageRequestId: req._id.toString(),
          shiftId: shift._id.toString(),
          actionHref: '/coverage',
          dedupeKey: `mgr:${NOTIF.SWAP_ACCEPTED}:${req._id}`,
        },
      );
    }

    return this.toPublic(req);
  }

  async declineSwap(actor: JwtPayload, requestId: string) {
    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.type !== CoverageType.SWAP || req.status !== CoverageStatus.PENDING) {
      throw new BadRequestException('Cannot decline this request');
    }
    if (req.targetUserId?.toString() !== actor.sub) {
      throw new ForbiddenException();
    }

    const shiftDecl = await this.shiftModel.findById(req.shiftId).exec();
    const beforeDecl = this.coverageReqSnapshot(req);
    req.status = CoverageStatus.CANCELLED;
    req.cancelReason = 'Declined by invited colleague';
    await req.save();
    const reqAfterDecl = await this.requestModel.findById(requestId).exec();
    if (reqAfterDecl && shiftDecl) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_SWAP_DECLINE,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: req._id.toString(),
        locationId: shiftDecl.locationId.toString(),
        relatedShiftId: req.shiftId.toString(),
        before: beforeDecl,
        after: this.coverageReqSnapshot(reqAfterDecl),
      });
    }

    await this.notifications.create(
      req.initiatorUserId.toString(),
      NOTIF.SWAP_DECLINED,
      'Swap declined',
      'Your swap request was declined.',
      req._id.toString(),
      {
        shiftId: req.shiftId.toString(),
        actionHref: '/coverage',
        dedupeKey: `swapdecl:${req._id}`,
      },
    );

    return this.toPublic(req);
  }

  async claimDrop(actor: JwtPayload, requestId: string) {
    if (actor.role !== Role.STAFF) {
      throw new ForbiddenException();
    }

    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.type !== CoverageType.DROP || req.status !== CoverageStatus.PENDING) {
      throw new BadRequestException('This shift is not available in the pool');
    }
    if (req.initiatorUserId.toString() === actor.sub) {
      throw new BadRequestException('You cannot claim your own drop');
    }

    const shift = await this.shiftModel.findById(req.shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');

    const v = await this.validation.validateAssignment(shift, actor.sub);
    if (!v.ok) {
      throw new BadRequestException(v.message);
    }

    const beforeClaim = this.coverageReqSnapshot(req);
    req.claimUserId = new Types.ObjectId(actor.sub);
    req.status = CoverageStatus.ACCEPTED;
    await req.save();
    const reqAfterClaim = await this.requestModel.findById(requestId).exec();
    if (reqAfterClaim) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_DROP_CLAIM,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: req._id.toString(),
        locationId: shift.locationId.toString(),
        relatedShiftId: shift._id.toString(),
        before: beforeClaim,
        after: this.coverageReqSnapshot(reqAfterClaim),
      });
    }

    const claimer = await this.usersService.findById(actor.sub);
    const cname = claimer ? this.displayName(claimer) : 'A colleague';

    await this.notifications.create(
      req.initiatorUserId.toString(),
      NOTIF.DROP_CLAIMED,
      'Your shift was claimed',
      `${cname} volunteered to cover. A manager must approve.`,
      req._id.toString(),
      {
        shiftId: shift._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `dropclaim:${req._id}:initiator`,
      },
    );
    await this.notifications.notifyManagersForLocation(
      shift.locationId.toString(),
      {
        kind: NOTIF.DROP_CLAIMED,
        title: 'Pool pickup needs approval',
        body: `${cname} claimed a pooled shift (pending approval).`,
        coverageRequestId: req._id.toString(),
        shiftId: shift._id.toString(),
        actionHref: '/coverage',
        dedupeKey: `mgr:${NOTIF.DROP_CLAIMED}:${req._id}`,
      },
    );

    return this.toPublic(req);
  }

  async cancelByInitiator(actor: JwtPayload, requestId: string) {
    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.initiatorUserId.toString() !== actor.sub) {
      throw new ForbiddenException();
    }
    if (req.status !== CoverageStatus.PENDING) {
      throw new BadRequestException('Only pending requests can be cancelled by you');
    }

    const shiftCan = await this.shiftModel.findById(req.shiftId).exec();
    const beforeCan = this.coverageReqSnapshot(req);
    req.status = CoverageStatus.CANCELLED;
    req.cancelReason = 'Cancelled by initiator';
    await req.save();
    const afterCan = await this.requestModel.findById(requestId).exec();
    if (afterCan && shiftCan) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_CANCEL,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: requestId,
        locationId: shiftCan.locationId.toString(),
        relatedShiftId: req.shiftId.toString(),
        before: beforeCan,
        after: this.coverageReqSnapshot(afterCan),
      });
    }

    if (req.type === CoverageType.SWAP && req.targetUserId) {
      await this.notifications.create(
        req.targetUserId.toString(),
        NOTIF.CANCELLED,
        'Swap request cancelled',
        'A swap request was withdrawn.',
        req._id.toString(),
        {
          shiftId: req.shiftId.toString(),
          actionHref: '/coverage',
          dedupeKey: `swapcancel:${req._id}:target`,
        },
      );
    }

    return this.toPublic(req);
  }

  async listMine(actor: JwtPayload) {
    const uid = new Types.ObjectId(actor.sub);
    const items = await this.requestModel
      .find({
        $or: [
          { initiatorUserId: uid },
          { targetUserId: uid },
          { claimUserId: uid },
        ],
      })
      .sort({ createdAt: -1 })
      .limit(100)
      .exec();

    return Promise.all(items.map((r) => this.toPublic(r)));
  }

  async listPool(actor: JwtPayload) {
    if (actor.role !== Role.STAFF) {
      throw new ForbiddenException();
    }

    const profile = await this.staffProfiles.findByUserId(actor.sub);
    const cert = new Set(
      (profile?.certifiedLocationIds ?? []).map((x) => x.toString()),
    );
    const skills = new Set((profile?.skillIds ?? []).map((x) => x.toString()));

    const drops = await this.requestModel
      .find({
        type: CoverageType.DROP,
        status: CoverageStatus.PENDING,
        initiatorUserId: { $ne: new Types.ObjectId(actor.sub) },
      })
      .exec();

    const out = [];
    for (const r of drops) {
      const shift = await this.shiftModel.findById(r.shiftId).exec();
      if (!shift) continue;
      if (!cert.has(shift.locationId.toString())) continue;
      if (!skills.has(shift.requiredSkillId.toString())) continue;

      const v = await this.validation.validateAssignment(shift, actor.sub);
      if (!v.ok) continue;

      out.push(await this.toPublic(r));
    }
    return out;
  }

  async listPendingApproval(actor: JwtPayload) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }

    const accepted = await this.requestModel
      .find({ status: CoverageStatus.ACCEPTED })
      .sort({ createdAt: 1 })
      .exec();

    const allowedLocs = await this.allowedLocationIds(actor);
    const filtered = [];
    for (const r of accepted) {
      const shift = await this.shiftModel.findById(r.shiftId).exec();
      if (!shift) continue;
      if (allowedLocs !== null && !allowedLocs.has(shift.locationId.toString())) {
        continue;
      }
      filtered.push(await this.toPublic(r));
    }
    return filtered;
  }

  private async allowedLocationIds(
    actor: JwtPayload,
  ): Promise<Set<string> | null> {
    if (actor.role === Role.ADMIN) return null;
    const u = await this.usersService.findById(actor.sub);
    return new Set((u?.managedLocationIds ?? []).map((x) => x.toString()));
  }

  async approve(actor: JwtPayload, requestId: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }

    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== CoverageStatus.ACCEPTED) {
      throw new BadRequestException('Request is not waiting for manager approval');
    }

    const shift = await this.shiftModel.findById(req.shiftId).exec();
    if (!shift) throw new NotFoundException('Shift not found');

    const locs = await this.allowedLocationIds(actor);
    if (locs !== null && !locs.has(shift.locationId.toString())) {
      throw new ForbiddenException('No access to this location');
    }

    const newUserId =
      req.type === CoverageType.SWAP
        ? req.targetUserId!.toString()
        : req.claimUserId!.toString();

    const freshShift = await this.shiftModel.findById(req.shiftId).exec();
    if (!freshShift) throw new NotFoundException('Shift not found');

    const v = await this.validation.validateAssignment(freshShift, newUserId);
    if (!v.ok) {
      throw new BadRequestException(
        `Cannot approve: scheduling rules would be violated for the covering employee — ${v.message}`,
      );
    }

    const auditReqBefore = this.coverageReqSnapshot(req);
    const assignUserIdsBefore = await this.shiftAssignmentUserIds(req.shiftId);

    const session = await this.connection.startSession();
    session.startTransaction();
    try {
      const shiftInTx = await this.shiftModel
        .findById(req.shiftId)
        .session(session)
        .exec();
      if (!shiftInTx) throw new NotFoundException('Shift not found');

      const reqInTx = await this.requestModel
        .findById(requestId)
        .session(session)
        .exec();
      if (!reqInTx || reqInTx.status !== CoverageStatus.ACCEPTED) {
        throw new BadRequestException('Request changed; refresh and try again');
      }

      reqInTx.status = CoverageStatus.APPROVED;
      reqInTx.approvedAt = new Date();
      reqInTx.approvedByUserId = new Types.ObjectId(actor.sub);
      await reqInTx.save({ session });

      await this.assignModel.deleteOne(
        {
          shiftId: shiftInTx._id,
          userId: reqInTx.initiatorUserId,
        },
        { session },
      );

      await this.assignModel.create(
        [
          {
            shiftId: shiftInTx._id,
            userId: new Types.ObjectId(newUserId),
          },
        ],
        { session },
      );

      shiftInTx.version = (shiftInTx.version ?? 0) + 1;
      await shiftInTx.save({ session });

      reqInTx.status = CoverageStatus.COMPLETED;
      reqInTx.completedAt = new Date();
      await reqInTx.save({ session });

      await session.commitTransaction();
    } catch (e) {
      await session.abortTransaction();
      throw e;
    } finally {
      session.endSession();
    }

    const initiator = await this.usersService.findById(req.initiatorUserId.toString());
    const cover = await this.usersService.findById(newUserId);
    const mgr = await this.usersService.findById(actor.sub);

    const body = `Manager ${mgr ? this.displayName(mgr) : ''} approved. ${cover ? this.displayName(cover) : 'Cover'} is now on the schedule.`;

    const sid = req.shiftId.toString();
    await this.notifications.create(
      req.initiatorUserId.toString(),
      NOTIF.APPROVED,
      'Coverage approved',
      body,
      req._id.toString(),
      {
        shiftId: sid,
        actionHref: '/schedule',
        dedupeKey: `appr:${req._id}:initiator`,
      },
    );
    await this.notifications.create(
      newUserId,
      NOTIF.APPROVED,
      'Coverage approved',
      `You are now assigned to the shift (replacing ${initiator ? this.displayName(initiator) : 'previous assignee'}).`,
      req._id.toString(),
      {
        shiftId: sid,
        actionHref: '/schedule',
        preferenceType: 'shift_assigned',
        dedupeKey: `appr:${req._id}:cover`,
      },
    );

    const reloaded = await this.requestModel.findById(requestId).exec();
    const assignUserIdsAfter = await this.shiftAssignmentUserIds(req.shiftId);
    if (reloaded) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_APPROVE,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: requestId,
        locationId: shift.locationId.toString(),
        relatedShiftId: sid,
        before: {
          request: auditReqBefore,
          shiftAssignmentUserIds: assignUserIdsBefore,
        },
        after: {
          request: this.coverageReqSnapshot(reloaded),
          shiftAssignmentUserIds: assignUserIdsAfter,
        },
      });
    }
    return reloaded ? this.toPublic(reloaded) : null;
  }

  async reject(actor: JwtPayload, requestId: string, reason?: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }

    const req = await this.requestModel.findById(requestId).exec();
    if (!req) throw new NotFoundException('Request not found');
    if (req.status !== CoverageStatus.ACCEPTED) {
      throw new BadRequestException('Request is not awaiting approval');
    }

    const shift = await this.shiftModel.findById(req.shiftId).exec();
    if (shift) {
      const locs = await this.allowedLocationIds(actor);
      if (locs !== null && !locs.has(shift.locationId.toString())) {
        throw new ForbiddenException();
      }
    }

    const beforeRej = this.coverageReqSnapshot(req);
    req.status = CoverageStatus.CANCELLED;
    req.cancelReason = reason ?? 'Rejected by manager';
    await req.save();
    const afterRej = await this.requestModel.findById(requestId).exec();
    if (afterRej && shift) {
      void this.audit.append({
        actor,
        action: AuditActions.COVERAGE_REJECT,
        entityType: AuditEntityTypes.COVERAGE_REQUEST,
        entityId: requestId,
        locationId: shift.locationId.toString(),
        relatedShiftId: req.shiftId.toString(),
        before: beforeRej,
        after: this.coverageReqSnapshot(afterRej),
        metadata: { reason: reason ?? undefined },
      });
    }

    const parties = [
      req.initiatorUserId.toString(),
      req.type === CoverageType.SWAP
        ? req.targetUserId?.toString()
        : req.claimUserId?.toString(),
    ].filter(Boolean) as string[];

    const shiftIdStr = req.shiftId.toString();
    for (const pid of new Set(parties)) {
      await this.notifications.create(
        pid,
        NOTIF.REJECTED,
        'Coverage request rejected',
        reason ?? 'A manager did not approve this coverage change.',
        req._id.toString(),
        {
          shiftId: shiftIdStr,
          actionHref: '/coverage',
          dedupeKey: `rej:${req._id}:${pid}`,
        },
      );
    }

    return this.toPublic(req);
  }

  /** When a manager edits shift times/details — invalidate open workflows */
  async cancelPendingForShift(shiftId: string, reason: string): Promise<void> {
    const sid = new Types.ObjectId(shiftId);
    const open = await this.requestModel
      .find({
        shiftId: sid,
        status: { $in: OPEN_STATUSES },
      })
      .exec();

    if (!open.length) return;

    await this.requestModel.updateMany(
      { shiftId: sid, status: { $in: OPEN_STATUSES } },
      {
        $set: {
          status: CoverageStatus.CANCELLED,
          cancelReason: reason,
        },
      },
    );

    const notified = new Set<string>();
    for (const r of open) {
      const ids = [
        r.initiatorUserId.toString(),
        r.targetUserId?.toString(),
        r.claimUserId?.toString(),
      ].filter(Boolean) as string[];
      for (const uid of ids) {
        if (notified.has(uid)) continue;
        notified.add(uid);
        await this.notifications.create(
          uid,
          NOTIF.SHIFT_MODIFIED,
          'Coverage request cancelled',
          reason,
          r._id.toString(),
          {
            shiftId: shiftId,
            actionHref: '/coverage',
            dedupeKey: `shmod:${r._id}:${uid}`,
          },
        );
      }
    }
  }

  async expireDueRequests(): Promise<number> {
    const now = new Date();
    const stale = await this.requestModel
      .find({
        status: { $in: OPEN_STATUSES },
        expiresAt: { $lte: now },
      })
      .exec();

    let n = 0;
    for (const r of stale) {
      const parties = new Set<string>([r.initiatorUserId.toString()]);
      if (r.targetUserId) parties.add(r.targetUserId.toString());
      if (r.claimUserId) parties.add(r.claimUserId.toString());

      r.status = CoverageStatus.EXPIRED;
      r.cancelReason = 'Expired (cutoff before shift start)';
      await r.save();
      n += 1;

      const expShiftId = r.shiftId.toString();
      for (const pid of parties) {
        await this.notifications.create(
          pid,
          NOTIF.EXPIRED,
          'Coverage request expired',
          'A swap or drop workflow hit the time cutoff before completion.',
          r._id.toString(),
          {
            shiftId: expShiftId,
            actionHref: '/coverage',
            dedupeKey: `exp:${r._id}:${pid}`,
          },
        );
      }
    }
    return n;
  }

  private async toPublic(r: CoverageRequestDocument) {
    const shift = await this.shiftModel.findById(r.shiftId).exec();
    const initiator = await this.usersService.findById(
      r.initiatorUserId.toString(),
    );
    const swapTarget = r.targetUserId
      ? await this.usersService.findById(r.targetUserId.toString())
      : null;
    const claimer = r.claimUserId
      ? await this.usersService.findById(r.claimUserId.toString())
      : null;

    let locationName: string | undefined;
    let locationTimeZone: string | undefined;
    let skillName: string | undefined;
    if (shift) {
      const loc = await this.locationsService.findById(
        shift.locationId.toString(),
      );
      locationName = loc?.name;
      locationTimeZone = loc?.timeZone;
      const sk = await this.skillsService.findById(
        shift.requiredSkillId.toString(),
      );
      skillName = sk?.name;
    }

    const receivingName =
      r.type === CoverageType.SWAP && swapTarget
        ? this.displayName(swapTarget)
        : r.type === CoverageType.DROP && claimer
          ? this.displayName(claimer)
          : undefined;

    return {
      id: r._id.toString(),
      type: r.type,
      status: r.status,
      shiftId: r.shiftId.toString(),
      initiatorUserId: r.initiatorUserId.toString(),
      targetUserId: r.targetUserId?.toString(),
      claimUserId: r.claimUserId?.toString(),
      message: r.message,
      expiresAt: r.expiresAt.toISOString(),
      cancelReason: r.cancelReason,
      approvedAt: r.approvedAt?.toISOString(),
      completedAt: r.completedAt?.toISOString(),
      createdAt: (r as { createdAt?: Date }).createdAt?.toISOString(),
      updatedAt: (r as { updatedAt?: Date }).updatedAt?.toISOString(),
      shiftStartUtc: shift?.startUtc?.toISOString(),
      shiftEndUtc: shift?.endUtc?.toISOString(),
      initiatorName: initiator ? this.displayName(initiator) : undefined,
      receivingStaffName: receivingName,
      locationName,
      locationTimeZone,
      skillName,
    };
  }
}
