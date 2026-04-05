import {
  Controller,
  Get,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuditLogService } from './audit-log.service';
import { AuditQueryDto } from './dto/audit-query.dto';

@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminAuditController {
  constructor(private readonly audit: AuditLogService) {}

  @Get()
  list(@Query() query: AuditQueryDto) {
    return this.audit.search({
      from: query.from,
      to: query.to,
      locationId: query.locationId,
      actorUserId: query.actorUserId,
      action: query.action,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Get('export.csv')
  async exportCsv(@Query() query: AuditQueryDto, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="audit-logs.csv"',
    );
    res.write('\uFEFF');
    res.write(this.audit.csvHeaderRow() + '\n');
    for await (const row of this.audit.iterateForExport({
      from: query.from,
      to: query.to,
      locationId: query.locationId,
      actorUserId: query.actorUserId,
      action: query.action,
    })) {
      res.write(this.audit.itemToCsvRow(row) + '\n');
    }
    res.end();
  }

  @Get('export.xlsx')
  async exportXlsx(@Query() query: AuditQueryDto, @Res() res: Response) {
    const XLSX = await import('xlsx');
    const rows: Record<string, unknown>[] = [];
    for await (const item of this.audit.iterateForExport({
      from: query.from,
      to: query.to,
      locationId: query.locationId,
      actorUserId: query.actorUserId,
      action: query.action,
    })) {
      rows.push({
        id: item.id,
        createdAt: item.createdAt,
        actorUserId: item.actorUserId,
        actorEmail: item.actorEmail ?? '',
        actorRole: item.actorRole,
        action: item.action,
        entityType: item.entityType,
        entityId: item.entityId,
        locationId: item.locationId ?? '',
        relatedShiftId: item.relatedShiftId ?? '',
        beforeJson: JSON.stringify(item.before ?? null),
        afterJson: JSON.stringify(item.after ?? null),
        metadataJson: JSON.stringify(item.metadata ?? null),
      });
    }
    const sheet = XLSX.utils.json_to_sheet(
      rows.length ? rows : [{ message: 'No rows' }],
    );
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Audit');
    const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="audit-logs.xlsx"',
    );
    res.send(buf);
  }
}
