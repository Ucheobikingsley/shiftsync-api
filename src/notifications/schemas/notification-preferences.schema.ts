import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import type { NotificationDeliveryChannel } from '../notification.constants';

export type NotificationPreferencesDocument =
  HydratedDocument<NotificationPreferences>;

@Schema({ timestamps: true, collection: 'notification_preferences' })
export class NotificationPreferences {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['in_app', 'in_app_email'],
    default: 'in_app',
  })
  deliveryChannel: NotificationDeliveryChannel;

  /** Preference type keys the user has turned off. */
  @Prop({ type: [String], default: [] })
  disabledTypes: string[];
}

export const NotificationPreferencesSchema = SchemaFactory.createForClass(
  NotificationPreferences,
);
