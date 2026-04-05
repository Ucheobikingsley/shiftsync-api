import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AvailabilityException,
  AvailabilityExceptionDocument,
} from './schemas/availability-exception.schema';
import {
  AvailabilityRecurring,
  AvailabilityRecurringDocument,
} from './schemas/availability-recurring.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateExceptionDto } from './dto/exception.dto';
import { CreateRecurringDto } from './dto/recurring.dto';

@Injectable()
export class AvailabilityService {
  constructor(
    @InjectModel(AvailabilityRecurring.name)
    private readonly recurringModel: Model<AvailabilityRecurringDocument>,
    @InjectModel(AvailabilityException.name)
    private readonly exceptionModel: Model<AvailabilityExceptionDocument>,
    private readonly notifications: NotificationsService,
  ) {}

  listRecurring(userId: string) {
    return this.recurringModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ dayOfWeek: 1, startMinute: 1 })
      .exec();
  }

  listExceptions(userId: string) {
    return this.exceptionModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ localDate: 1 })
      .exec();
  }

  async addRecurring(userId: string, dto: CreateRecurringDto) {
    const doc = await this.recurringModel.create({
      userId: new Types.ObjectId(userId),
      dayOfWeek: dto.dayOfWeek,
      startMinute: dto.startMinute,
      endMinute: dto.endMinute,
    });
    void this.notifications.onStaffAvailabilityChanged(userId);
    return doc;
  }

  async deleteRecurring(userId: string, id: string) {
    const r = await this.recurringModel.findOneAndDelete({
      _id: id,
      userId: new Types.ObjectId(userId),
    });
    if (!r) throw new NotFoundException('Recurring slot not found');
    void this.notifications.onStaffAvailabilityChanged(userId);
  }

  async addException(userId: string, dto: CreateExceptionDto) {
    const doc = await this.exceptionModel.create({
      userId: new Types.ObjectId(userId),
      localDate: dto.localDate,
      kind: dto.kind,
      startMinute: dto.startMinute,
      endMinute: dto.endMinute,
    });
    void this.notifications.onStaffAvailabilityChanged(userId);
    return doc;
  }

  async deleteException(userId: string, id: string) {
    const r = await this.exceptionModel.findOneAndDelete({
      _id: id,
      userId: new Types.ObjectId(userId),
    });
    if (!r) throw new NotFoundException('Exception not found');
    void this.notifications.onStaffAvailabilityChanged(userId);
  }
}
