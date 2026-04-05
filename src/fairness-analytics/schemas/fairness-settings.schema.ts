import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MSchema } from 'mongoose';

export type FairnessSettingsDocument = HydratedDocument<FairnessSettings>;

export type PremiumShiftRule = {
  label: string;
  dayOfWeek: number;
  startHour: number;
  endHour: number;
};

const PremiumShiftRuleSchema = new MSchema(
  {
    label: { type: String, required: true, trim: true },
    dayOfWeek: { type: Number, required: true, min: 0, max: 6 },
    startHour: { type: Number, required: true, min: 0, max: 23 },
    endHour: { type: Number, required: true, min: 1, max: 24 },
  },
  { _id: false },
);

@Schema({ timestamps: true })
export class FairnessSettings {
  @Prop({ required: true, unique: true, default: 'default' })
  key: string;

  @Prop({ type: [PremiumShiftRuleSchema], default: [] })
  premiumRules: PremiumShiftRule[];
}

export const FairnessSettingsSchema =
  SchemaFactory.createForClass(FairnessSettings);
