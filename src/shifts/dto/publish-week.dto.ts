import { IsDateString, IsMongoId } from 'class-validator';

export class PublishWeekDto {
  @IsMongoId()
  locationId: string;

  /** Any instant inside the ISO week to publish (stored in UTC) */
  @IsDateString()
  weekAnchorUtc: string;
}
