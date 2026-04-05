import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export enum AvailabilityExceptionKind {
  /** Entire local calendar day unavailable */
  UNAVAILABLE_FULL_DAY = 'unavailable_full_day',
  /** Partial window unavailable on that local date */
  UNAVAILABLE_WINDOW = 'unavailable_window',
  /** Extra availability beyond recurring pattern */
  AVAILABLE_WINDOW = 'available_window',
}

export type AvailabilityExceptionDocument = HydratedDocument<AvailabilityException>;

@Schema({ timestamps: true })
export class AvailabilityException {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** Calendar date in StaffProfile.availabilityTimeZone (YYYY-MM-DD) */
  @Prop({ required: true })
  localDate: string;

  @Prop({ enum: AvailabilityExceptionKind, required: true })
  kind: AvailabilityExceptionKind;

  @Prop({ min: 0, max: 24 * 60 })
  startMinute?: number;

  @Prop({ min: 0, max: 24 * 60 })
  endMinute?: number;
}

export const AvailabilityExceptionSchema =
  SchemaFactory.createForClass(AvailabilityException);
AvailabilityExceptionSchema.index({ userId: 1, localDate: 1 });
