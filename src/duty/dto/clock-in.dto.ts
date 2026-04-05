import { IsMongoId } from 'class-validator';

export class DutyClockInDto {
  @IsMongoId()
  shiftId: string;
}
