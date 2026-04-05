import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocationsService } from '../locations/locations.service';

/**
 * Seeds the four Coastal Eats venues used for manager scope and staff certifications.
 */
@Injectable()
export class LocationsSeedService implements OnModuleInit {
  private readonly logger = new Logger(LocationsSeedService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly locationsService: LocationsService,
  ) {}

  async onModuleInit() {
    if (this.config.get('SEED_LOCATIONS') !== 'true') return;
    await this.seedLocations();
  }

  async seedLocations(): Promise<{ created: number }> {
    const { created } = await this.locationsService.seedDefaults();
    if (created > 0) {
      this.logger.log(
        `Locations seed: inserted ${created} new venue(s) (certifiable sites)`,
      );
    } else {
      this.logger.log(
        'Locations seed: all default venues already present',
      );
    }
    return { created };
  }

  async runCli(): Promise<number> {
    await this.seedLocations();
    return 0;
  }
}
