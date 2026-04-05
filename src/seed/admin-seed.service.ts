import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { Role } from '../common/enums/role.enum';
import { User, UserDocument } from '../users/schemas/user.schema';

export type AdminSeedResult = 'created' | 'skipped' | 'missing-env';

@Injectable()
export class AdminSeedService implements OnModuleInit {
  private readonly logger = new Logger(AdminSeedService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async onModuleInit() {
    if (this.config.get('SEED_ADMIN') !== 'true') return;
    await this.seedAdmin();
  }

  /**
   * Idempotent: skips if a user with ADMIN_EMAIL already exists.
   * Uses ADMIN_EMAIL, ADMIN_PASSWORD, optional ADMIN_FIRST_NAME / ADMIN_LAST_NAME.
   */
  async seedAdmin(): Promise<AdminSeedResult> {
    const email = this.config.get<string>('ADMIN_EMAIL')?.trim().toLowerCase();
    const password = this.config.get<string>('ADMIN_PASSWORD');
    const firstName =
      this.config.get<string>('ADMIN_FIRST_NAME')?.trim() || 'Admin';
    const lastName =
      this.config.get<string>('ADMIN_LAST_NAME')?.trim() || 'User';

    if (!email || !password) {
      this.logger.error(
        'Set ADMIN_EMAIL and ADMIN_PASSWORD in .env (or SEED_ADMIN=true with those vars on app start).',
      );
      return 'missing-env';
    }

    const existing = await this.userModel.findOne({ email }).exec();
    if (existing) {
      if (existing.role !== Role.ADMIN) {
        this.logger.warn(
          `Admin seed skipped: ${email} exists with role "${existing.role}"`,
        );
      } else {
        this.logger.log(`Admin seed skipped: user already exists (${email})`);
      }
      return 'skipped';
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await this.userModel.create({
      email,
      passwordHash,
      firstName,
      lastName,
      role: Role.ADMIN,
      managedLocationIds: [],
    });

    this.logger.log(`Admin user created: ${email}`);
    return 'created';
  }

  /** For CLI: exit 0 on success/skip, 1 if credentials missing. */
  async runCli(): Promise<number> {
    const result = await this.seedAdmin();
    if (result === 'missing-env') return 1;
    return 0;
  }
}
