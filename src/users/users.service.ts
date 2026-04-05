import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { StaffProfilesService } from '../staff-profiles/staff-profiles.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { User, UserDocument } from './schemas/user.schema';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private readonly staffProfiles: StaffProfilesService,
  ) {}

  async create(data: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    role: Role;
    managedLocationIds?: Types.ObjectId[];
  }): Promise<UserDocument> {
    const doc = new this.userModel({
      ...data,
      managedLocationIds: data.managedLocationIds ?? [],
    });
    return doc.save();
  }

  async createFromDto(dto: CreateUserDto): Promise<UserDocument> {
    if (dto.role === Role.STAFF) {
      throw new BadRequestException(
        'Use POST /users/staff to create staff (skills and certifications are required).',
      );
    }
    if (dto.role === Role.MANAGER) {
      if (!dto.managedLocationIds?.length) {
        throw new BadRequestException(
          'Managers must be assigned at least one managed location.',
        );
      }
    }
    const existing = await this.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already registered');
    }
    const passwordHash = await bcrypt.hash(dto.password, 12);
    return this.create({
      email: dto.email,
      passwordHash,
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: dto.role,
      managedLocationIds: dto.managedLocationIds?.map(
        (id) => new Types.ObjectId(id),
      ),
    });
  }

  async createStaff(
    dto: CreateStaffDto,
    actor: JwtPayload,
  ) {
    const existing = await this.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    if (actor.role === Role.MANAGER) {
      const mgr = await this.findById(actor.sub);
      const allowed = new Set(
        (mgr?.managedLocationIds ?? []).map((x) => x.toString()),
      );
      for (const locId of dto.certifiedLocationIds) {
        if (!allowed.has(locId)) {
          throw new ForbiddenException(
            'You can only add certifications for locations you manage',
          );
        }
      }
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.create({
      email: dto.email,
      passwordHash,
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: Role.STAFF,
      managedLocationIds: [],
    });

    const profile = await this.staffProfiles.createInitialProfile(
      user._id.toString(),
      {
        skillIds: dto.skillIds,
        certifiedLocationIds: dto.certifiedLocationIds,
        availabilityTimeZone: dto.availabilityTimeZone,
      },
    );

    return {
      user: this.toPublic(user),
      profile: this.staffProfiles.toPublic(profile),
    };
  }

  findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase() }).exec();
  }

  findById(id: string): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.userModel.findById(id).exec();
  }

  async listForAdmin(): Promise<UserDocument[]> {
    return this.userModel.find().sort({ lastName: 1, firstName: 1 }).exec();
  }

  async listActiveStaffPublic(): Promise<
    { id: string; firstName: string; lastName: string; email: string }[]
  > {
    const users = await this.userModel
      .find({ role: Role.STAFF, isActive: true })
      .sort({ lastName: 1, firstName: 1 })
      .exec();
    return users.map((u) => ({
      id: u._id.toString(),
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
    }));
  }

  async updateForAdmin(
    actorId: string,
    targetId: string,
    dto: UpdateUserDto,
  ): Promise<UserDocument> {
    if (actorId === targetId && dto.isActive === false) {
      throw new ForbiddenException('You cannot deactivate your own account');
    }
    return this.update(targetId, dto);
  }

  async update(id: string, dto: UpdateUserDto): Promise<UserDocument> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    if (dto.firstName !== undefined) user.firstName = dto.firstName;
    if (dto.lastName !== undefined) user.lastName = dto.lastName;
    if (dto.role !== undefined) user.role = dto.role;
    if (dto.isActive !== undefined) user.isActive = dto.isActive;
    if (dto.managedLocationIds !== undefined) {
      user.managedLocationIds = dto.managedLocationIds.map(
        (x) => new Types.ObjectId(x),
      );
    }
    if (dto.password) {
      user.passwordHash = await bcrypt.hash(dto.password, 12);
    }
    return user.save();
  }

  toPublic(user: UserDocument) {
    return {
      id: user._id.toString(),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      managedLocationIds: user.managedLocationIds.map((x) => x.toString()),
      isActive: user.isActive,
    };
  }
}
