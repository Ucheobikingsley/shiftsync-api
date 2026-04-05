import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LocationsModule } from '../locations/locations.module';
import { ShiftsModule } from '../shifts/shifts.module';
import { User, UserSchema } from '../users/schemas/user.schema';
import { ShiftAssignment, ShiftAssignmentSchema } from '../shifts/schemas/shift-assignment.schema';
import { Shift, ShiftSchema } from '../shifts/schemas/shift.schema';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Shift.name, schema: ShiftSchema },
      { name: ShiftAssignment.name, schema: ShiftAssignmentSchema },
      { name: User.name, schema: UserSchema },
    ]),
    LocationsModule,
    ShiftsModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
