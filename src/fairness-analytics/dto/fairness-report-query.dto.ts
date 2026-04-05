import { Type } from 'class-transformer';
import {
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class FairnessReportQueryDto {
  @IsISO8601()
  fromUtc: string;

  @IsISO8601()
  toUtc: string;

  @IsOptional()
  @IsMongoId()
  locationId?: string;

  /** Only shifts requiring this skill (role) */
  @IsOptional()
  @IsMongoId()
  skillId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  department?: string;
}
