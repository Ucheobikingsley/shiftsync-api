import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateDropDto {
  @IsMongoId()
  shiftId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}
