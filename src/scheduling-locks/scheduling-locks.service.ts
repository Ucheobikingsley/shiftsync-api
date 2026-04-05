import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { User, UserDocument } from '../users/schemas/user.schema';
import type { AcquireSchedulingLockDto } from './dto/acquire-scheduling-lock.dto';
import {
  SchedulingLock,
  SchedulingLockDocument,
} from './schemas/scheduling-lock.schema';

export type LockSnapshot = {
  id: string;
  staffUserId: string;
  heldByUserId: string;
  heldByName: string;
  contextShiftId: string;
  expiresAt: string;
};

@Injectable()
export class SchedulingLocksService {
  constructor(
    @InjectModel(SchedulingLock.name)
    private readonly lockModel: Model<SchedulingLockDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly config: ConfigService,
  ) {}

  private ttlMs(): number {
    return Number(this.config.get('SCHEDULING_LOCK_TTL_MS') ?? 120_000);
  }

  private async holderName(userId: string): Promise<string> {
    const u = await this.userModel.findById(userId).exec();
    return u ? `${u.firstName} ${u.lastName}` : userId;
  }

  async listActive(actor: JwtPayload): Promise<LockSnapshot[]> {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      return [];
    }
    const now = new Date();
    const docs = await this.lockModel
      .find({ expiresAt: { $gt: now } })
      .exec();
    const out: LockSnapshot[] = [];
    for (const d of docs) {
      out.push({
        id: d._id.toString(),
        staffUserId: d.staffUserId.toString(),
        heldByUserId: d.heldByUserId.toString(),
        heldByName: await this.holderName(d.heldByUserId.toString()),
        contextShiftId: d.contextShiftId.toString(),
        expiresAt: d.expiresAt.toISOString(),
      });
    }
    return out;
  }

  async acquire(actor: JwtPayload, dto: AcquireSchedulingLockDto) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.ttlMs());

    const existing = await this.lockModel
      .findOne({ staffUserId: new Types.ObjectId(dto.staffUserId) })
      .exec();

    if (existing && existing.expiresAt > now) {
      const sameHolder =
        existing.heldByUserId.toString() === actor.sub &&
        existing.contextShiftId.toString() === dto.contextShiftId;
      if (sameHolder) {
        existing.expiresAt = expiresAt;
        await existing.save();
        return {
          lockId: existing._id.toString(),
          expiresAt: existing.expiresAt.toISOString(),
          renewed: true as const,
        };
      }
      const name = await this.holderName(existing.heldByUserId.toString());
      throw new ConflictException(
        `Another manager (${name}) is currently assigning this staff member.`,
      );
    }

    if (existing) {
      await existing.deleteOne();
    }

    const doc = await this.lockModel.create({
      staffUserId: new Types.ObjectId(dto.staffUserId),
      heldByUserId: new Types.ObjectId(actor.sub),
      contextShiftId: new Types.ObjectId(dto.contextShiftId),
      expiresAt,
    });

    return {
      lockId: doc._id.toString(),
      expiresAt: doc.expiresAt.toISOString(),
      renewed: false as const,
    };
  }

  async release(actor: JwtPayload, staffUserId: string) {
    if (actor.role !== Role.ADMIN && actor.role !== Role.MANAGER) {
      throw new ForbiddenException();
    }
    const q: Record<string, unknown> = {
      staffUserId: new Types.ObjectId(staffUserId),
    };
    if (actor.role === Role.MANAGER) {
      q.heldByUserId = new Types.ObjectId(actor.sub);
    }
    await this.lockModel.deleteOne(q).exec();
    return { ok: true as const };
  }

  /**
   * Managers must hold a valid lock matching shift + assignee before assign.
   * Admins may omit lockId.
   */
  async assertLockForAssign(
    actor: JwtPayload,
    staffUserId: string,
    shiftId: string,
    lockId: string | undefined,
  ): Promise<void> {
    if (actor.role === Role.ADMIN) return;
    if (!lockId) {
      throw new ConflictException(
        'Acquire a scheduling lock before assigning (another manager may be assigning this person). Use POST /scheduling-locks first.',
      );
    }
    const now = new Date();
    const lock = await this.lockModel.findById(lockId).exec();
    if (!lock || lock.expiresAt <= now) {
      throw new ConflictException(
        'Scheduling lock expired or invalid. Refresh and try again.',
      );
    }
    if (lock.staffUserId.toString() !== staffUserId) {
      throw new ConflictException('Lock does not match selected staff member.');
    }
    if (lock.contextShiftId.toString() !== shiftId) {
      throw new ConflictException('Lock does not match this shift.');
    }
    if (lock.heldByUserId.toString() !== actor.sub) {
      throw new ConflictException(
        'This assignment lock is held by another manager.',
      );
    }
    await lock.deleteOne();
  }
}
