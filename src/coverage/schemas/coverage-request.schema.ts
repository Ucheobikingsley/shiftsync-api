import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { CoverageStatus } from '../enums/coverage-status.enum';
import { CoverageType } from '../enums/coverage-type.enum';

export type CoverageRequestDocument = HydratedDocument<CoverageRequest>;

@Schema({ timestamps: true })
export class CoverageRequest {
  @Prop({ enum: CoverageType, required: true })
  type: CoverageType;

  @Prop({ enum: CoverageStatus, required: true, default: CoverageStatus.PENDING })
  status: CoverageStatus;

  @Prop({ type: Types.ObjectId, ref: 'Shift', required: true })
  shiftId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  initiatorUserId: Types.ObjectId;

  /** Swap only: staff member who must accept */
  @Prop({ type: Types.ObjectId, ref: 'User' })
  targetUserId?: Types.ObjectId;

  /** Drop only: staff who claimed the open slot */
  @Prop({ type: Types.ObjectId, ref: 'User' })
  claimUserId?: Types.ObjectId;

  @Prop()
  message?: string;

  /** Requests invalid after this instant (shift start − 24h) */
  @Prop({ required: true })
  expiresAt: Date;

  @Prop()
  cancelReason?: string;

  @Prop()
  approvedAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  approvedByUserId?: Types.ObjectId;

  @Prop()
  completedAt?: Date;
}

export const CoverageRequestSchema =
  SchemaFactory.createForClass(CoverageRequest);
CoverageRequestSchema.index({ shiftId: 1, status: 1 });
CoverageRequestSchema.index({ initiatorUserId: 1, status: 1 });
CoverageRequestSchema.index({ targetUserId: 1, status: 1 });
CoverageRequestSchema.index({ expiresAt: 1, status: 1 });
CoverageRequestSchema.index({ type: 1, status: 1 });
