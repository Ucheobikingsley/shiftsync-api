import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CoverageService } from './coverage.service';

@Injectable()
export class CoverageExpiryJob {
  private readonly logger = new Logger(CoverageExpiryJob.name);

  constructor(private readonly coverage: CoverageService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async expireCoverageRequests() {
    try {
      const n = await this.coverage.expireDueRequests();
      if (n > 0) {
        this.logger.log(`Marked ${n} coverage request(s) as expired`);
      }
    } catch (err) {
      this.logger.error('Coverage expiry job failed', err);
    }
  }
}
