import { IsMongoId, IsOptional, IsString, MinLength } from 'class-validator';

export class AssignShiftDto {
  @IsMongoId()
  userId: string;

  /**
   * Required for managers: acquire via POST /scheduling-locks before assign
   * so two managers cannot assign the same person concurrently.
   */
  @IsOptional()
  @IsMongoId()
  schedulingLockId?: string;

  /** Required when assigning on the 7th consecutive working day (manager acknowledgment). */
  @IsOptional()
  @IsString()
  @MinLength(15, {
    message:
      'complianceOverrideReason must be at least 15 characters when a consecutive-day override applies',
  })
  complianceOverrideReason?: string;
}
