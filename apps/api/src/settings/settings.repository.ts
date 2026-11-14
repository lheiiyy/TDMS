import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

export interface SettingRow {
  id: string;
  setting_key: string;
  value: string;
  value_type: string;
  group: string;
  effective_from: string;
  set_by: string | null;
  reason: string | null;
  supersedes_id: string | null;
}

const COLUMNS = `id, setting_key, value, value_type, "group",
  to_char(effective_from, 'YYYY-MM-DD') as effective_from, set_by, reason, supersedes_id`;

/** The only place with SQL on `settings` (layers). Read side only in this PR. */
@Injectable()
export class SettingsRepository {
  /** The newest version of a key (the head of its chain), whatever its effective date. */
  async headOf(tx: Transaction, key: string): Promise<SettingRow | null> {
    assertTransaction(tx, 'SettingsRepository.headOf');
    const rows = await tx.$queryRawUnsafe<SettingRow[]>(
      `select ${COLUMNS} from settings where setting_key = $1 order by effective_from desc, id desc limit 1`,
      key,
    );
    return rows[0] ?? null;
  }

  /** The version in force on a date: the latest with effective_from on or before it. */
  async effectiveOn(tx: Transaction, key: string, date: string): Promise<SettingRow | null> {
    assertTransaction(tx, 'SettingsRepository.effectiveOn');
    const rows = await tx.$queryRawUnsafe<SettingRow[]>(
      `select ${COLUMNS} from settings where setting_key = $1 and effective_from <= $2::date
       order by effective_from desc, id desc limit 1`,
      key,
      date,
    );
    return rows[0] ?? null;
  }
}
