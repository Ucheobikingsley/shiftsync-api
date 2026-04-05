import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module';
import { CoverageModule } from './coverage/coverage.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DutyModule } from './duty/duty.module';
import { FairnessAnalyticsModule } from './fairness-analytics/fairness-analytics.module';
import { AuditModule } from './audit/audit.module';
import { AvailabilityModule } from './availability/availability.module';
import { NotificationsModule } from './notifications/notifications.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { LocationsModule } from './locations/locations.module';
import { SeedModule } from './seed/seed.module';
import { ShiftsModule } from './shifts/shifts.module';
import { SkillsModule } from './skills/skills.module';
import { StaffProfilesModule } from './staff-profiles/staff-profiles.module';
import { UsersModule } from './users/users.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGODB_URI'),
      }),
    }),
    UsersModule,
    AuthModule,
    LocationsModule,
    SkillsModule,
    StaffProfilesModule,
    AvailabilityModule,
    NotificationsModule,
    AuditModule,
    ShiftsModule,
    CoverageModule,
    DashboardModule,
    FairnessAnalyticsModule,
    DutyModule,
    SeedModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
