import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
import { SettingsRepository, type SettingRow } from './settings.repository.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Settings read side (FS-10 PR 1). A pending setting (no approved row yet) is absent and gives
 * CONFIG_MISSING; there is never a guessed default (CONFIGURATION R7, API-CONTRACT).
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: SettingsRepository,
    private readonly registry: SettingRegistry,
    private readonly clock: Clock,
  ) {}

  /** The version of `key` in force on `date` (default: today from the Clock port). */
  async getEffective(key: string, date?: string): Promise<SettingRow> {
    const on = date ?? this.clock.today();
    if (!DATE.test(on) || Number.isNaN(Date.parse(`${on}T00:00:00Z`)))
      throw errors.validation([
        { path: 'date', code: 'FORMAT', message: 'Must be a date as yyyy-mm-dd.' },
      ]);
    if (!this.registry.get(key))
      throw errors.validation([
        { path: 'key', code: 'UNKNOWN', message: 'This setting is not defined.' },
      ]);
    return this.uow.run(async (tx) => {
      const row = await this.repo.effectiveOn(tx, key, on);
      if (!row) throw errors.configMissing(`No approved value for setting ${key}.`);
      return row;
    });
  }
}
