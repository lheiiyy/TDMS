import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { BaseRepository } from '../database/base.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

export interface HolidayRow {
  id: string;
  /** yyyy-mm-dd */
  date: string;
  name: string;
  scope: string | null;
  is_active: boolean;
  row_version: number;
}

/** The columns a caller may see (no star). */
export const HOLIDAY_COLUMNS = ['id', 'date', 'name', 'scope', 'is_active', 'row_version'] as const;

// The date is returned as plain text so no time zone can move it.
const SELECT = HOLIDAY_COLUMNS.map((c) =>
  c === 'date' ? `to_char(date, 'YYYY-MM-DD') as date` : `"${c}"`,
).join(', ');

/** The only place with SQL on `holidays` (layers). */
@Injectable()
export class HolidaysRepository extends BaseRepository {
  /** Reads one row and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<HolidayRow | null> {
    assertTransaction(tx, 'HolidaysRepository.getForUpdate');
    const rows = await tx.$queryRawUnsafe<HolidayRow[]>(
      `select ${SELECT} from holidays where id = $1 for update`,
      id,
    );
    return rows[0] ?? null;
  }

  /** Every column of the row (for the delete snapshot in history), locked until the transaction ends. */
  async getFullForUpdate(tx: Transaction, id: string): Promise<Record<string, unknown> | null> {
    assertTransaction(tx, 'HolidaysRepository.getFullForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select *, to_char(date, 'YYYY-MM-DD') as date_text from holidays where id = $1 for update`,
      id,
    );
    const row = rows[0];
    if (!row) return null;
    // Every column is kept (select *); only the date is swapped for its plain text form.
    const { date_text, ...rest } = row;
    return { ...rest, date: date_text };
  }

  /** Holidays by date; inactive ones only when `activeOnly` is false. `from` and `to` are inclusive yyyy-mm-dd bounds. */
  async listHolidays(
    tx: Transaction,
    filter: { from?: string; to?: string; activeOnly: boolean },
  ): Promise<HolidayRow[]> {
    assertTransaction(tx, 'HolidaysRepository.listHolidays');
    return tx.$queryRawUnsafe<HolidayRow[]>(
      `select ${SELECT} from holidays
        where ($1::boolean = false or is_active)
          and ($2::date is null or date >= $2::date)
          and ($3::date is null or date <= $3::date)
        order by date, scope nulls first, id`,
      filter.activeOnly,
      filter.from ?? null,
      filter.to ?? null,
    );
  }

  /** A taken (date, scope), active or not, gives VALIDATION (CFG-020; null scope equals null scope). */
  async insert(
    tx: Transaction,
    row: Pick<HolidayRow, 'id' | 'date' | 'name' | 'scope'>,
    userId: string | null,
  ): Promise<HolidayRow> {
    assertTransaction(tx, 'HolidaysRepository.insert');
    const rows = await tx.$queryRawUnsafe<HolidayRow[]>(
      `insert into holidays (id, date, name, scope, created_by, updated_by)
       values ($1, $2::date, $3, $4, $5, $5)
       on conflict on constraint holidays_date_scope_unique do nothing
       returning ${SELECT}`,
      row.id,
      row.date,
      row.name,
      row.scope,
      userId,
    );
    if (!rows[0])
      throw errors.validation([
        {
          path: 'date',
          code: 'DUPLICATE',
          message: 'A holiday already exists for this date and scope.',
        },
      ]);
    return rows[0];
  }

  /** Optimistic update: row_version +1, CONFLICT with the current row when stale. */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: { name?: string; is_active?: boolean },
    userId: string | null,
  ): Promise<HolidayRow> {
    await this.updateVersioned(
      tx,
      'holidays',
      id,
      expectedVersion,
      { ...changes, updated_by: userId },
      ['id'],
    );
    // The database clock stamps the change; a repository never reads the application clock.
    await tx.$executeRawUnsafe(`update holidays set updated_at = now() where id = $1`, id);
    // Reloaded so the date comes back as text (updateVersioned returns raw column types).
    const rows = await tx.$queryRawUnsafe<HolidayRow[]>(
      `select ${SELECT} from holidays where id = $1`,
      id,
    );
    return rows[0]!;
  }

  /** Physical delete, only at the version the caller read. Returns false when the row changed. */
  async deleteAt(tx: Transaction, id: string, expectedVersion: number): Promise<boolean> {
    assertTransaction(tx, 'HolidaysRepository.deleteAt');
    const n = await tx.$executeRawUnsafe(
      `delete from holidays where id = $1 and row_version = $2`,
      id,
      expectedVersion,
    );
    return n === 1;
  }
}
