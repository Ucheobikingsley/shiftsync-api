import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateSwapDto {
  @IsMongoId()
  shiftId: string;

  @IsMongoId()
  targetUserId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}
