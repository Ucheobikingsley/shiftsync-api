import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';
import { StaffProfilesService } from '../staff-profiles/staff-profiles.service';
import { UsersService } from '../users/users.service';
import {
  NOTIFICATION_PREFERENCE_TYPES,
  NOTIFICATION_TYPE_LABELS,
  type NotificationDeliveryChannel,
  type NotificationPreferenceType,
  preferenceTypeForKind,
} from './notification.constants';
import {
  NotificationEntry,
  NotificationDocument,
} from './schemas/notification.schema';
import {
  NotificationPreferences,
  NotificationPreferencesDocument,
} from './schemas/notification-preferences.schema';

const DEDUPE_WINDOW_MS = 86_400_000; // 24h

export type NotifyParams = {
  userId: string;
  preferenceType: NotificationPreferenceType;
  kind: string;
  title: string;
  body: string;
  coverageRequestId?: string;
  shiftId?: string;
  actionHref?: string;
  dedupeKey?: string;
};

function serializeNotification(doc: {
  _id: Types.ObjectId;
  kind: string;
  category?: string;
  title: string;
  body: string;
  read: boolean;
  createdAt?: Date;
  coverageRequestId?: Types.ObjectId;
  shiftId?: Types.ObjectId;
  actionHref?: string;
}) {
  const category =
    (doc.category as NotificationPreferenceType | undefined) ??
    preferenceTypeForKind(doc.kind);
  return {
    _id: doc._id.toString(),
    kind: doc.kind,
    category,
    title: doc.title,
    body: doc.body,
    read: doc.read,
    createdAt: (doc.createdAt ?? new Date()).toISOString(),
    coverageRequestId: doc.coverageRequestId?.toString(),
    shiftId: doc.shiftId?.toString(),
    actionHref: doc.actionHref,
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectModel(NotificationEntry.name)
    private readonly notificationModel: Model<NotificationDocument>,
    @InjectModel(NotificationPreferences.name)
    private readonly prefsModel: Model<NotificationPreferencesDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly staffProfiles: StaffProfilesService,
    private readonly usersService: UsersService,
  ) {}

  private async getOrCreatePrefs(
    userId: string,
  ): Promise<NotificationPreferencesDocument> {
    const uid = new Types.ObjectId(userId);
    let doc = await this.prefsModel.findOne({ userId: uid }).exec();
    if (!doc) {
      doc = await this.prefsModel.create({
        userId: uid,
        deliveryChannel: 'in_app',
        disabledTypes: [],
      });
    }
    return doc;
  }

  private isTypeEnabled(
    disabledTypes: string[],
    preferenceType: NotificationPreferenceType,
  ): boolean {
    return !disabledTypes.includes(preferenceType);
  }

  /**
   * Delivers one notification if preferences allow; never throws to callers.
   */
  async notify(params: NotifyParams): Promise<void> {
    try {
      await this.notifyOrThrow(params);
    } catch (e) {
      this.logger.warn(
        `Notification skipped/failed for user ${params.userId}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async notifyOrThrow(params: NotifyParams): Promise<NotificationDocument | null> {
    const prefs = await this.getOrCreatePrefs(params.userId);
    if (!this.isTypeEnabled(prefs.disabledTypes, params.preferenceType)) {
      return null;
    }

    if (params.dedupeKey) {
      const since = new Date(Date.now() - DEDUPE_WINDOW_MS);
      const dup = await this.notificationModel
        .findOne({
          userId: new Types.ObjectId(params.userId),
          dedupeKey: params.dedupeKey,
          createdAt: { $gte: since },
        })
        .exec();
      if (dup) return null;
    }

    const doc = await this.notificationModel.create({
      userId: new Types.ObjectId(params.userId),
      kind: params.kind,
      category: params.preferenceType,
      title: params.title,
      body: params.body,
      read: false,
      coverageRequestId: params.coverageRequestId
        ? new Types.ObjectId(params.coverageRequestId)
        : undefined,
      shiftId: params.shiftId
        ? new Types.ObjectId(params.shiftId)
        : undefined,
      actionHref: params.actionHref,
      dedupeKey: params.dedupeKey,
    });

    if (prefs.deliveryChannel === 'in_app_email') {
      const user = await this.usersService.findById(params.userId);
      const email = user?.email ?? params.userId;
      this.logger.log(
        `[email-sim] to=${email} | ${params.title} | ${params.body.slice(0, 200)}`,
      );
    }

    return doc;
  }

  /** Backward-compatible entry used by coverage flows; applies prefs + dedupe. */
  async create(
    userId: string,
    kind: string,
    title: string,
    body: string,
    coverageRequestId?: string,
    options?: {
      preferenceType?: NotificationPreferenceType;
      shiftId?: string;
      actionHref?: string;
      dedupeKey?: string;
    },
  ): Promise<void> {
    const preferenceType =
      options?.preferenceType ?? preferenceTypeForKind(kind);
    await this.notify({
      userId,
      preferenceType,
      kind,
      title,
      body,
      coverageRequestId,
      shiftId: options?.shiftId,
      actionHref: options?.actionHref,
      dedupeKey: options?.dedupeKey,
    });
  }

  async notifyManagersForLocation(
    locationId: string,
    params: Omit<NotifyParams, 'userId' | 'preferenceType'> & {
      preferenceType?: NotificationPreferenceType;
    },
  ): Promise<void> {
    const preferenceType = params.preferenceType ?? 'manager_coverage';
    const admins = await this.userModel
      .find({ role: Role.ADMIN, isActive: true })
      .exec();
    const managers = await this.userModel
      .find({
        role: Role.MANAGER,
        isActive: true,
        managedLocationIds: new Types.ObjectId(locationId),
      })
      .exec();
    const seen = new Set<string>();
    const { preferenceType: _pt, ...rest } = params;
    for (const u of [...admins, ...managers]) {
      const id = u._id.toString();
      if (seen.has(id)) continue;
      seen.add(id);
      await this.notify({
        userId: id,
        preferenceType,
        ...rest,
      });
    }
  }

  async notifyManagersCompliance(
    locationId: string,
    title: string,
    body: string,
    shiftId: string,
    dedupeKey: string,
  ): Promise<void> {
    await this.notifyManagersForLocation(locationId, {
      kind: 'compliance.assign_warning',
      title,
      body,
      shiftId,
      actionHref: '/compliance',
      dedupeKey,
      preferenceType: 'compliance_alerts',
    });
  }

  /** After staff changes recurring availability or exceptions. */
  async onStaffAvailabilityChanged(staffUserId: string): Promise<void> {
    const profile = await this.staffProfiles.findByUserId(staffUserId);
    const locIds = (profile?.certifiedLocationIds ?? []).map((x) =>
      x.toString(),
    );
    if (!locIds.length) return;

    const user = await this.usersService.findById(staffUserId);
    const name = user
      ? `${user.firstName} ${user.lastName}`.trim()
      : 'A staff member';

    const minuteBucket = Math.floor(Date.now() / 60_000);
    for (const locationId of locIds) {
      await this.notifyManagersForLocation(locationId, {
        kind: 'staff.availability_changed',
        title: 'Availability updated',
        body: `${name} updated their availability. Review if you are building schedules.`,
        actionHref: '/schedule',
        dedupeKey: `avail:${staffUserId}:${locationId}:${minuteBucket}`,
        preferenceType: 'staff_availability',
      });
    }
  }

  async getPreferencesForUser(userId: string) {
    const prefs = await this.getOrCreatePrefs(userId);
    const typeLabels: Record<string, string> = { ...NOTIFICATION_TYPE_LABELS };
    return {
      deliveryChannel: prefs.deliveryChannel as NotificationDeliveryChannel,
      disabledTypes: [...prefs.disabledTypes],
      typeLabels,
      availableTypes: [...NOTIFICATION_PREFERENCE_TYPES],
    };
  }

  async updatePreferences(
    userId: string,
    patch: {
      deliveryChannel?: NotificationDeliveryChannel;
      disabledTypes?: string[];
    },
  ) {
    const prefs = await this.getOrCreatePrefs(userId);
    if (patch.deliveryChannel !== undefined) {
      prefs.deliveryChannel = patch.deliveryChannel;
    }
    if (patch.disabledTypes !== undefined) {
      const allowed = new Set<string>(NOTIFICATION_PREFERENCE_TYPES);
      prefs.disabledTypes = patch.disabledTypes.filter((k) => allowed.has(k));
    }
    await prefs.save();
    return this.getPreferencesForUser(userId);
  }

  async listForUser(
    userId: string,
    limit = 50,
    offset = 0,
  ): Promise<{
    items: ReturnType<typeof serializeNotification>[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const uid = new Types.ObjectId(userId);
    const [items, total] = await Promise.all([
      this.notificationModel
        .find({ userId: uid })
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(Math.min(Math.max(limit, 1), 100))
        .lean()
        .exec(),
      this.notificationModel.countDocuments({ userId: uid }).exec(),
    ]);
    return {
      items: items.map((r) => serializeNotification(r)),
      total,
      limit,
      offset,
    };
  }

  async unreadCount(userId: string): Promise<number> {
    return this.notificationModel.countDocuments({
      userId: new Types.ObjectId(userId),
      read: false,
    });
  }

  async markRead(userId: string, id: string): Promise<void> {
    await this.notificationModel.updateOne(
      {
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
      },
      { read: true },
    );
  }

  async markAllRead(userId: string): Promise<void> {
    await this.notificationModel.updateMany(
      { userId: new Types.ObjectId(userId), read: false },
      { read: true },
    );
  }
}
