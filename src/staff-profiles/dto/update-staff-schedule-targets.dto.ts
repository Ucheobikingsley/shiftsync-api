import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class UpdateStaffScheduleTargetsDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(168)
  weeklyTargetHours?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;
}
