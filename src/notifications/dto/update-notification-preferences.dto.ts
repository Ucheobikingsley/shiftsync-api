import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';
import type { NotificationDeliveryChannel } from '../notification.constants';

const CHANNELS: NotificationDeliveryChannel[] = ['in_app', 'in_app_email'];

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsIn(CHANNELS)
  deliveryChannel?: NotificationDeliveryChannel;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  disabledTypes?: string[];
}

export class NotificationPreferencesResponseDto {
  deliveryChannel!: NotificationDeliveryChannel;
  disabledTypes!: string[];
  typeLabels!: Record<string, string>;
  availableTypes!: string[];
}
