import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../users/schemas/user.schema';
import { SchedulingLocksController } from './scheduling-locks.controller';
import { SchedulingLocksService } from './scheduling-locks.service';
import {
  SchedulingLock,
  SchedulingLockSchema,
} from './schemas/scheduling-lock.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: SchedulingLock.name, schema: SchedulingLockSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [SchedulingLocksController],
  providers: [SchedulingLocksService],
  exports: [SchedulingLocksService],
})
export class SchedulingLocksModule {}
