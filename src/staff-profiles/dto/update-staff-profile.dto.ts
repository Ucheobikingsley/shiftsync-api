import { Type } from 'class-transformer';
import {
  IsArray,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateStaffProfileDto {
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  skillIds?: string[];

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  certifiedLocationIds?: string[];

  @IsOptional()
  @IsString()
  availabilityTimeZone?: string;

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
