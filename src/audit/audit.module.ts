import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminAuditController } from './admin-audit.controller';
import { AuditLogService } from './audit-log.service';
import { AuditLogEntry, AuditLogSchema } from './schemas/audit-log.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuditLogEntry.name, schema: AuditLogSchema },
    ]),
  ],
  controllers: [AdminAuditController],
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditModule {}
