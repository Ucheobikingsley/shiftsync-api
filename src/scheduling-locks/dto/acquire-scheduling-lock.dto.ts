import { IsMongoId } from 'class-validator';

export class AcquireSchedulingLockDto {
  @IsMongoId()
  staffUserId: string;

  @IsMongoId()
  contextShiftId: string;
}
