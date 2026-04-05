import { IsOptional, IsString } from 'class-validator';

/** Staff may only adjust how recurring availability is interpreted */
export class StaffUpdateSelfDto {
  @IsOptional()
  @IsString()
  availabilityTimeZone?: string;
}
