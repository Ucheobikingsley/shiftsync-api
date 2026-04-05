import { IsInt, Max, Min } from 'class-validator';

export class CreateRecurringDto {
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @IsInt()
  @Min(0)
  @Max(24 * 60)
  startMinute: number;

  @IsInt()
  @Min(0)
  @Max(24 * 60)
  endMinute: number;
}
