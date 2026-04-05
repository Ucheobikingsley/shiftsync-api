import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LocationDocument = HydratedDocument<Location>;

@Schema({ timestamps: true })
export class Location {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ trim: true })
  code: string;

  /** IANA timezone for display and local-day boundaries */
  @Prop({ required: true, default: 'America/Los_Angeles' })
  timeZone: string;

  @Prop({ trim: true })
  address: string;
}

export const LocationSchema = SchemaFactory.createForClass(Location);
LocationSchema.index({ name: 1 });
/** Stable key for idempotent seeding (one document per venue code) */
LocationSchema.index({ code: 1 }, { unique: true, sparse: true });
