import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type SchedulingLockDocument = HydratedDocument<SchedulingLock>;

/** At most one active lock per staff user (enforced by unique index). */
@Schema({ timestamps: true })
export class SchedulingLock {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  staffUserId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  heldByUserId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Shift', required: true })
  contextShiftId: Types.ObjectId;

  @Prop({ required: true })
  expiresAt: Date;
}

export const SchedulingLockSchema =
  SchemaFactory.createForClass(SchedulingLock);

SchedulingLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
