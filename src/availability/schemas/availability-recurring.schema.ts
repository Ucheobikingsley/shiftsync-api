import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AvailabilityRecurringDocument = HydratedDocument<AvailabilityRecurring>;

/**
 * Weekly pattern in StaffProfile.availabilityTimeZone.
 * dayOfWeek: 0 = Sunday ... 6 = Saturday
 */
@Schema({ timestamps: true })
export class AvailabilityRecurring {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, min: 0, max: 6 })
  dayOfWeek: number;

  /** Minutes from midnight in anchor TZ, e.g. 9:30 = 570 */
  @Prop({ required: true, min: 0, max: 24 * 60 })
  startMinute: number;

  @Prop({ required: true, min: 0, max: 24 * 60 })
  endMinute: number;
}

export const AvailabilityRecurringSchema =
  SchemaFactory.createForClass(AvailabilityRecurring);
AvailabilityRecurringSchema.index({ userId: 1, dayOfWeek: 1 });
