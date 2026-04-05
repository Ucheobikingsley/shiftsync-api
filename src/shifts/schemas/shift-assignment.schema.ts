import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type ShiftAssignmentDocument = HydratedDocument<ShiftAssignment>;

@Schema({ timestamps: true })
export class ShiftAssignment {
  @Prop({ type: Types.ObjectId, ref: 'Shift', required: true })
  shiftId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;
}

export const ShiftAssignmentSchema =
  SchemaFactory.createForClass(ShiftAssignment);
ShiftAssignmentSchema.index({ shiftId: 1, userId: 1 }, { unique: true });
ShiftAssignmentSchema.index({ userId: 1 });
ShiftAssignmentSchema.index({ shiftId: 1 });
