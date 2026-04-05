import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsMongoId,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class CreateStaffDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;

  @IsString()
  firstName: string;

  @IsString()
  lastName: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsMongoId({ each: true })
  skillIds: string[];

  @IsArray()
  @ArrayMinSize(1)
  @IsMongoId({ each: true })
  certifiedLocationIds: string[];

  @IsOptional()
  @IsString()
  availabilityTimeZone?: string;
}
