import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RejectCoverageDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
