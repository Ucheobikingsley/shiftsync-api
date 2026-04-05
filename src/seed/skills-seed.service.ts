import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkillsService } from '../skills/skills.service';

@Injectable()
export class SkillsSeedService implements OnModuleInit {
  private readonly logger = new Logger(SkillsSeedService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly skillsService: SkillsService,
  ) {}

  async onModuleInit() {
    if (this.config.get('SEED_SKILLS') !== 'true') return;
    await this.seedSkills();
  }

  async seedSkills(): Promise<{ created: number }> {
    const { created } = await this.skillsService.seedDefaults();
    if (created > 0) {
      this.logger.log(`Skills seed: inserted ${created} new skill(s)`);
    } else {
      this.logger.log('Skills seed: all default skills already present');
    }
    return { created };
  }

  async runCli(): Promise<number> {
    await this.seedSkills();
    return 0;
  }
}
