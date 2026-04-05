import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type StaffProfileDocument = HydratedDocument<StaffProfile>;

/**
 * One-to-one with User where role === staff.
 * Skills and location certifications live here.
 */
@Schema({ timestamps: true })
export class StaffProfile {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  @Prop({ type: [Types.ObjectId], ref: 'Skill', default: [] })
  skillIds: Types.ObjectId[];

  @Prop({ type: [Types.ObjectId], ref: 'Location', default: [] })
  certifiedLocationIds: Types.ObjectId[];

  /** Recurring availability windows use this IANA timezone */
  @Prop({ default: 'America/Los_Angeles' })
  availabilityTimeZone: string;

  /** Desired / contracted weekly hours for fairness vs actual analytics */
  @Prop({ min: 0, max: 168 })
  weeklyTargetHours?: number;

  /** Optional grouping for reports (e.g. Front of house) */
  @Prop({ trim: true })
  department?: string;
}

export const StaffProfileSchema = SchemaFactory.createForClass(StaffProfile);
StaffProfileSchema.index({ userId: 1 }, { unique: true });
StaffProfileSchema.index({ skillIds: 1 });
StaffProfileSchema.index({ certifiedLocationIds: 1 });
