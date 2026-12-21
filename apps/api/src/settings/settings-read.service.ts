import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock } from './clock.port.js';
import { SettingRegistry } from './setting-registry.js';
import { SettingsRepository, type SettingRow } from './settings.repository.js';

export interface SettingView {
  key: string;
  value_type: string;
  group: string;
  /** The version in force today, or null when no approved value exists ("not set"; never a default). */
  in_force: SettingRow | null;
}
export interface SettingDetail extends SettingView {
  history: SettingRow[];
}

/** Settings reads (FS-27a, PERM-112). Read only: writes nothing and no audit row; `SettingsService` is not changed. */
@Injectable()
export class SettingsReadService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: SettingsRepository,
    private readonly registry: SettingRegistry,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<SettingView[]> {
    const today = this.clock.today();
    return this.uow.run(async (tx) => {
      const out: SettingView[] = [];
      for (const d of this.registry.all())
        out.push({
          key: d.key,
          value_type: d.valueType,
          group: d.group,
          in_force: await this.repo.effectiveOn(tx, d.key, today),
        });
      return out;
    });
  }

  /** An unregistered key answers NOT_FOUND. */
  async get(key: string): Promise<SettingDetail> {
    const d = this.registry.get(key);
    if (!d) throw errors.notFound();
    const today = this.clock.today();
    return this.uow.run(async (tx) => ({
      key: d.key,
      value_type: d.valueType,
      group: d.group,
      in_force: await this.repo.effectiveOn(tx, d.key, today),
      history: await this.repo.historyOf(tx, d.key),
    }));
  }
}
