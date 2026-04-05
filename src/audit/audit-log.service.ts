import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { AuditLogEntry, AuditLogDocument } from './schemas/audit-log.schema';

export type AppendAuditParams = {
  actor: JwtPayload;
  action: string;
  entityType: string;
  entityId: string;
  locationId?: string;
  relatedShiftId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
};

function serializeDoc(doc: AuditLogDocument) {
  const ts = doc.get('createdAt') as Date | undefined;
  return {
    id: doc._id.toString(),
    actorUserId: doc.actorUserId.toString(),
    actorRole: doc.actorRole,
    actorEmail: doc.actorEmail,
    action: doc.action,
    entityType: doc.entityType,
    entityId: doc.entityId,
    locationId: doc.locationId?.toString(),
    relatedShiftId: doc.relatedShiftId,
    before: doc.before ?? null,
    after: doc.after ?? null,
    metadata: doc.metadata ?? null,
    createdAt: ts instanceof Date ? ts.toISOString() : new Date().toISOString(),
  };
}

@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(
    @InjectModel(AuditLogEntry.name)
    private readonly model: Model<AuditLogDocument>,
  ) {}

  /**
   * Append-only. Failures are logged and do not throw (primary flows must succeed).
   */
  async append(params: AppendAuditParams): Promise<void> {
    try {
      await this.model.create({
        actorUserId: new Types.ObjectId(params.actor.sub),
        actorRole: params.actor.role,
        actorEmail: params.actor.email,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        locationId: params.locationId
          ? new Types.ObjectId(params.locationId)
          : undefined,
        relatedShiftId: params.relatedShiftId,
        before: params.before ?? undefined,
        after: params.after ?? undefined,
        metadata: params.metadata,
      });
    } catch (e) {
      this.logger.error(
        `Audit append failed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async listForShift(
    shiftId: string,
    limit = 50,
    offset = 0,
  ): Promise<{
    items: ReturnType<typeof serializeDoc>[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const filter = {
      $or: [
        { entityType: 'shift', entityId: shiftId },
        { relatedShiftId: shiftId },
      ],
    };
    const [rows, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(Math.min(Math.max(limit, 1), 200))
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return {
      items: rows.map((d) => serializeDoc(d)),
      total,
      limit,
      offset,
    };
  }

  buildFilter(query: {
    from?: string;
    to?: string;
    locationId?: string;
    actorUserId?: string;
    action?: string;
  }): Record<string, unknown> {
    const filter: Record<string, unknown> = {};
    if (query.from || query.to) {
      filter.createdAt = {};
      if (query.from)
        (filter.createdAt as Record<string, Date>).$gte = new Date(query.from);
      if (query.to)
        (filter.createdAt as Record<string, Date>).$lte = new Date(query.to);
    }
    if (query.locationId) {
      filter.locationId = new Types.ObjectId(query.locationId);
    }
    if (query.actorUserId) {
      filter.actorUserId = new Types.ObjectId(query.actorUserId);
    }
    if (query.action?.trim()) {
      filter.action = query.action.trim();
    }
    return filter;
  }

  async search(query: {
    from?: string;
    to?: string;
    locationId?: string;
    actorUserId?: string;
    action?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: ReturnType<typeof serializeDoc>[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const filter = this.buildFilter(query);
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    const [rows, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);
    return {
      items: rows.map((d) => serializeDoc(d)),
      total,
      limit,
      offset,
    };
  }

  async *iterateForExport(query: {
    from?: string;
    to?: string;
    locationId?: string;
    actorUserId?: string;
    action?: string;
  }): AsyncGenerator<ReturnType<typeof serializeDoc>> {
    const filter = this.buildFilter(query);
    const batch = 500;
    let skip = 0;
    for (;;) {
      const rows = await this.model
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(batch)
        .exec();
      if (!rows.length) break;
      for (const d of rows) yield serializeDoc(d);
      if (rows.length < batch) break;
      skip += batch;
    }
  }

  static csvEscape(value: string): string {
    if (value.includes('"') || value.includes(',') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  csvHeaderRow(): string {
    return [
      'id',
      'createdAt',
      'actorUserId',
      'actorEmail',
      'actorRole',
      'action',
      'entityType',
      'entityId',
      'locationId',
      'relatedShiftId',
      'beforeJson',
      'afterJson',
      'metadataJson',
    ].join(',');
  }

  itemToCsvRow(item: ReturnType<typeof serializeDoc>): string {
    const cells = [
      item.id,
      item.createdAt,
      item.actorUserId,
      item.actorEmail ?? '',
      item.actorRole,
      item.action,
      item.entityType,
      item.entityId,
      item.locationId ?? '',
      item.relatedShiftId ?? '',
      JSON.stringify(item.before ?? null),
      JSON.stringify(item.after ?? null),
      JSON.stringify(item.metadata ?? null),
    ];
    return cells.map((c) => AuditLogService.csvEscape(c)).join(',');
  }
}
