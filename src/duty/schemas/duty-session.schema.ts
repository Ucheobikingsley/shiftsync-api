import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type DutySessionDocument = HydratedDocument<DutySession>;

/** One open session per staff at a time (enforce in service). */
@Schema({ timestamps: true })
export class DutySession {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Shift', required: true })
  shiftId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Location', required: true })
  locationId: Types.ObjectId;

  @Prop({ required: true })
  clockInAt: Date;

  /** When set, staff is on break until cleared. */
  @Prop()
  breakStartedAt?: Date;

  @Prop()
  clockOutAt?: Date;
}

export const DutySessionSchema = SchemaFactory.createForClass(DutySession);
DutySessionSchema.index({ userId: 1, clockOutAt: 1 });
DutySessionSchema.index({ locationId: 1, clockOutAt: 1 });
