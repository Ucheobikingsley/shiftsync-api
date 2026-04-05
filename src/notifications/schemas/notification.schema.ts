import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<NotificationEntry>;

@Schema({ timestamps: true, collection: 'notifications' })
export class NotificationEntry {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Detailed event code (stable for clients / filtering). */
  @Prop({ required: true })
  kind: string;

  /** Preference bucket; may be omitted on legacy documents. */
  @Prop()
  category?: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  body: string;

  @Prop({ default: false })
  read: boolean;

  @Prop({ type: Types.ObjectId, ref: 'CoverageRequest' })
  coverageRequestId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Shift' })
  shiftId?: Types.ObjectId;

  /** In-app router path, e.g. `/schedule`, `/coverage`. */
  @Prop()
  actionHref?: string;

  /** If set, skip creating another with same key for this user within the dedupe window. */
  @Prop()
  dedupeKey?: string;
}

export const NotificationSchema =
  SchemaFactory.createForClass(NotificationEntry);
NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, dedupeKey: 1, createdAt: -1 });
