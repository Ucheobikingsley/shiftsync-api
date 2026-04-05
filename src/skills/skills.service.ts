import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Skill, SkillDocument } from './schemas/skill.schema';

/** Default Coastal Eats / restaurant roles — keyed by unique `code`. */
export const DEFAULT_SKILLS: ReadonlyArray<{ name: string; code: string }> = [
  { name: 'Server', code: 'SERVER' },
  { name: 'Bartender', code: 'BARTENDER' },
  { name: 'Line Cook', code: 'LINE_COOK' },
  { name: 'Host', code: 'HOST' },
];

@Injectable()
export class SkillsService {
  constructor(
    @InjectModel(Skill.name) private skillModel: Model<SkillDocument>,
  ) {}

  /**
   * Ensures each default skill exists (idempotent; safe to run many times).
   * Inserts missing rows only; does not remove or overwrite existing names.
   */
  async seedDefaults(): Promise<{ created: number }> {
    let created = 0;
    for (const row of DEFAULT_SKILLS) {
      const res = await this.skillModel.updateOne(
        { code: row.code },
        { $setOnInsert: { name: row.name, code: row.code } },
        { upsert: true },
      );
      if (res.upsertedCount) created += 1;
    }
    return { created };
  }

  list(): Promise<SkillDocument[]> {
    return this.skillModel.find().sort({ name: 1 }).exec();
  }

  findById(id: string) {
    return this.skillModel.findById(id).exec();
  }
}
