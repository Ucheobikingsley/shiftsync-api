import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ComplianceOverrideLogDocument =
  HydratedDocument<ComplianceOverrideLog>;

@Schema({ timestamps: true })
export class ComplianceOverrideLog {
  @Prop({ type: Types.ObjectId, ref: 'Shift', required: true })
  shiftId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  assigneeUserId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  managerUserId: Types.ObjectId;

  @Prop({ required: true })
  ruleCode: string;

  @Prop({ required: true })
  reason: string;
}

export const ComplianceOverrideLogSchema = SchemaFactory.createForClass(
  ComplianceOverrideLog,
);
