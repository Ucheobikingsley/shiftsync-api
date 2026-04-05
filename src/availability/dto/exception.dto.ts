import { IsEnum, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { AvailabilityExceptionKind } from '../schemas/availability-exception.schema';

export class CreateExceptionDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  localDate: string;

  @IsEnum(AvailabilityExceptionKind)
  kind: AvailabilityExceptionKind;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(24 * 60)
  startMinute?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(24 * 60)
  endMinute?: number;
}
