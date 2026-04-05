import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { ShiftStatus } from '../../common/enums/shift-status.enum';

export class UpdateShiftDto {
  @IsOptional()
  @IsMongoId()
  requiredSkillId?: string;

  @IsOptional()
  @IsMongoId()
  locationId?: string;

  /** If any wall-time field is sent, send all three; server recomputes UTC in location TZ. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'shiftDate must be YYYY-MM-DD',
  })
  shiftDate?: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'startTime must be HH:mm (24h)',
  })
  startTime?: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'endTime must be HH:mm (24h)',
  })
  endTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  userTimeZone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetLocationTimeZone?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  headcount?: number;

  @IsOptional()
  @IsEnum(ShiftStatus)
  status?: ShiftStatus;

  /** Optimistic concurrency */
  @IsInt()
  version: number;
}
