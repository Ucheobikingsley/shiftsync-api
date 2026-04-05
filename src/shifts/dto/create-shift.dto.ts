import { IsInt, IsMongoId, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

export class CreateShiftDto {
  @IsMongoId()
  locationId: string;

  @IsMongoId()
  requiredSkillId: string;

  /** Calendar date as entered in the client (YYYY-MM-DD). */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'shiftDate must be YYYY-MM-DD',
  })
  shiftDate: string;

  /** Start clock time as entered (24h HH:mm). Interpreted as wall time in the location timezone. */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'startTime must be HH:mm (24h)',
  })
  startTime: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'endTime must be HH:mm (24h)',
  })
  endTime: string;

  /** Client device / user IANA timezone (for audit; conversion uses location timezone). */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  userTimeZone?: string;

  /** Should match the location’s IANA timezone when provided (sanity check). */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetLocationTimeZone?: string;

  @IsInt()
  @Min(1)
  headcount: number;
}
