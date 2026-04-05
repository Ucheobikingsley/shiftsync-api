import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  AvailabilityException,
  AvailabilityExceptionSchema,
} from './schemas/availability-exception.schema';
import {
  AvailabilityRecurring,
  AvailabilityRecurringSchema,
} from './schemas/availability-recurring.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { AvailabilityController } from './availability.controller';
import { AvailabilityService } from './availability.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AvailabilityRecurring.name, schema: AvailabilityRecurringSchema },
      { name: AvailabilityException.name, schema: AvailabilityExceptionSchema },
    ]),
    NotificationsModule,
  ],
  controllers: [AvailabilityController],
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
