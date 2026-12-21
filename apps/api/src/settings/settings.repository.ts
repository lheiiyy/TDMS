import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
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

/** The only place with SQL on `settings` (layers). Read side and the version insert. */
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

  /** Every version of a key, newest first (FS-27a read route: the version history). */
  async historyOf(tx: Transaction, key: string): Promise<SettingRow[]> {
    assertTransaction(tx, 'SettingsRepository.historyOf');
    return tx.$queryRawUnsafe<SettingRow[]>(
      `select ${COLUMNS} from settings where setting_key = $1 order by effective_from desc, id desc`,
      key,
    );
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

  /**
   * Serialises savers of one key until the transaction ends, so the head check in the service is
   * authoritative (this also covers two first versions, which no unique key would catch).
   */
  async lockKey(tx: Transaction, key: string): Promise<void> {
    assertTransaction(tx, 'SettingsRepository.lockKey');
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${'settings:' + key}))`;
  }

  /**
   * Inserts one new version. Insert-only: nothing is updated. `supersedesId` is the head the writer
   * read (null for a first version). The database unique keys are the last guard on a race: a second
   * row superseding the same head, or a second row for the same key and date, gives CONFLICT.
   */
  async insertVersion(tx: Transaction, row: SettingRow): Promise<SettingRow> {
    assertTransaction(tx, 'SettingsRepository.insertVersion');
    const saved = await tx.$queryRawUnsafe<SettingRow[]>(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, set_by, reason, supersedes_id)
       values ($1, $2, $3, $4, $5, $6::date, $7, $8, $9)
       on conflict do nothing
       returning ${COLUMNS}`,
      row.id,
      row.setting_key,
      row.value,
      row.value_type,
      row.group,
      row.effective_from,
      row.set_by,
      row.reason,
      row.supersedes_id,
    );
    if (saved[0]) return saved[0];
    // A unique key was taken by a concurrent saver: report the head that won.
    throw errors.conflict(await this.headOf(tx, row.setting_key));
  }
}
