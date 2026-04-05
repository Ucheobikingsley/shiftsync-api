import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ShiftStatus } from '../../common/enums/shift-status.enum';

export type ShiftDocument = HydratedDocument<Shift>;

@Schema({ timestamps: true })
export class Shift {
  @Prop({ type: Types.ObjectId, ref: 'Location', required: true })
  locationId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Skill', required: true })
  requiredSkillId: Types.ObjectId;

  @Prop({ required: true })
  startUtc: Date;

  @Prop({ required: true })
  endUtc: Date;

  @Prop({ required: true, min: 1 })
  headcount: number;

  @Prop({ enum: ShiftStatus, default: ShiftStatus.DRAFT })
  status: ShiftStatus;

  @Prop()
  publishedAt?: Date;

  /** ISO week key for grouping published schedules: e.g. 2026-W14 */
  @Prop()
  weekKey?: string;

  /** Optimistic concurrency for concurrent manager edits */
  @Prop({ default: 0 })
  version: number;
}

export const ShiftSchema = SchemaFactory.createForClass(Shift);
ShiftSchema.index({ locationId: 1, startUtc: 1 });
ShiftSchema.index({ status: 1, weekKey: 1 });
ShiftSchema.index({ startUtc: 1, endUtc: 1 });
