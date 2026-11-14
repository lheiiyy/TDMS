import { Injectable } from '@nestjs/common';
import { dates, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter, type FieldChange } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { HolidaysRepository, type HolidayRow } from './holidays.repository.js';

const ENTITY = 'holidays';
const TEXT = /^[^\u0000-\u001f]{1,200}$/;
const NOT_BLANK = /\S/;
const INT32_MAX = 2147483647;
const HOLIDAY_ID = /^HOL-[0-9]{6}$/;

function text(v: unknown): v is string {
  return typeof v === 'string' && TEXT.test(v) && NOT_BLANK.test(v);
}
function field(path: string, message: string): { path: string; code: string; message: string } {
  return { path, code: 'FORMAT', message };
}

export interface AddHolidayInput {
  /** yyyy-mm-dd */
  date: string;
  name: string;
  /** Null or omitted = nationwide. No scope values are defined by DATA-MODEL. */
  scope?: string | null;
  userId?: string | null;
}
export interface RenameHolidayInput {
  id: string;
  rowVersion: number;
  name: string;
  userId?: string | null;
}
export interface HolidayRef {
  id: string;
  rowVersion: number;
  userId?: string | null;
}
export interface ListHolidaysInput {
  from?: string;
  to?: string;
  activeOnly?: boolean;
}

/**
 * HolidayService (FS-11 PR 2, DATA-MODEL ENT-004, CFG-020). A date is unique per date and scope,
 * active or not (a null scope equals a null scope). The date and scope never change: a moved holiday
 * is a deactivate plus an add (decision 6), so rename edits the name only. Deactivated holidays stay
 * in the list with is_active = false. Delete is physical and saves the full old row in
 * record_history (field `deleted_row`) in the same transaction (decision 4). Every change writes its
 * audit row (`HOLIDAY.*`) and history in the same transaction; a stale row_version gives CONFLICT.
 */
@Injectable()
export class HolidayService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: HolidaysRepository,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
  ) {}

  /** Holidays by date, optionally within inclusive `from` and `to`; inactive ones only when `activeOnly` is false. */
  async list(input: ListHolidaysInput = {}): Promise<HolidayRow[]> {
    const problems = [];
    if (input.from !== undefined && !dates.isValidDate(input.from))
      problems.push(field('from', 'Must be a valid date, yyyy-mm-dd.'));
    if (input.to !== undefined && !dates.isValidDate(input.to))
      problems.push(field('to', 'Must be a valid date, yyyy-mm-dd.'));
    if (input.from !== undefined && input.to !== undefined && input.from > input.to)
      problems.push(field('from', 'Must not be after the end date.'));
    if (problems.length > 0) throw errors.validation(problems);
    return this.uow.run((tx) =>
      this.repo.listHolidays(tx, {
        from: input.from,
        to: input.to,
        activeOnly: input.activeOnly ?? false,
      }),
    );
  }

  async add(input: AddHolidayInput): Promise<HolidayRow> {
    const problems = [];
    if (!dates.isValidDate(input.date))
      problems.push(field('date', 'Must be a valid date, yyyy-mm-dd.'));
    if (!text(input.name)) problems.push(field('name', 'Required, up to 200 characters.'));
    const scope = input.scope ?? null;
    if (scope !== null && !text(scope))
      problems.push(field('scope', 'Up to 200 characters, or leave empty for nationwide.'));
    if (problems.length > 0) throw errors.validation(problems);
    return this.uow.run(async (tx) => {
      const saved = await this.repo.insert(
        tx,
        {
          id: await this.ids.allocate('HOL', undefined, tx),
          date: input.date,
          name: input.name,
          scope,
        },
        input.userId ?? null,
      );
      await this.writeAudit(tx, 'HOLIDAY.ADDED', saved.id, null, saved, input.userId);
      return saved;
    });
  }

  /** Renames only; the date and scope are not editable. */
  async rename(input: RenameHolidayInput): Promise<HolidayRow> {
    if (!text(input.name))
      throw errors.validation([field('name', 'Required, up to 200 characters.')]);
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, input.id, input.rowVersion);
      if (old.name === input.name) return old; // nothing changed: no version bump, no audit
      const saved = await this.repo.update(
        tx,
        input.id,
        input.rowVersion,
        { name: input.name },
        input.userId ?? null,
      );
      await this.writeHistory(tx, old, saved, ['name'], input.userId);
      await this.writeAudit(tx, 'HOLIDAY.RENAMED', saved.id, old, saved, input.userId);
      return saved;
    });
  }

  async deactivate(input: HolidayRef): Promise<HolidayRow> {
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, input.id, input.rowVersion);
      if (!old.is_active) return old;
      const saved = await this.repo.update(
        tx,
        input.id,
        input.rowVersion,
        { is_active: false },
        input.userId ?? null,
      );
      await this.writeHistory(tx, old, saved, ['is_active'], input.userId);
      await this.writeAudit(tx, 'HOLIDAY.DEACTIVATED', saved.id, old, saved, input.userId);
      return saved;
    });
  }

  async delete(input: HolidayRef): Promise<void> {
    await this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, input.id, input.rowVersion);
      // The full old row (every column) is kept so the recycle-bin slice can restore it.
      const full = await this.repo.getFullForUpdate(tx, old.id);
      await this.history.writeFields(tx, [
        {
          id: await this.ids.allocate('HIS', undefined, tx),
          entity: ENTITY,
          recordId: old.id,
          field: 'deleted_row',
          oldValue: full,
          newValue: null,
          userId: input.userId ?? null,
        },
      ]);
      if (!(await this.repo.deleteAt(tx, old.id, input.rowVersion)))
        throw errors.conflict(await this.repo.getForUpdate(tx, old.id));
      await this.writeAudit(tx, 'HOLIDAY.DELETED', old.id, old, null, input.userId);
    });
  }

  /** Locks the row; NOT_FOUND, or CONFLICT for a stale version. */
  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<HolidayRow> {
    const problems = [];
    if (typeof id !== 'string' || !HOLIDAY_ID.test(id))
      problems.push(field('id', 'Must look like HOL-000001.'));
    if (!Number.isInteger(rowVersion) || rowVersion < 1 || rowVersion > INT32_MAX)
      problems.push(field('rowVersion', 'Must be a whole number from 1 to 2147483647.'));
    if (problems.length > 0) throw errors.validation(problems);
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  private async writeHistory(
    tx: Transaction,
    old: HolidayRow,
    now: HolidayRow,
    fields: (keyof HolidayRow)[],
    userId?: string | null,
  ): Promise<void> {
    const changes: FieldChange[] = [];
    for (const f of fields) {
      if (old[f] === now[f]) continue;
      changes.push({
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: now.id,
        field: f,
        oldValue: old[f],
        newValue: now[f],
        userId: userId ?? null,
      });
    }
    await this.history.writeFields(tx, changes);
  }

  private async writeAudit(
    tx: Transaction,
    action: string,
    id: string,
    oldValue: HolidayRow | null,
    newValue: HolidayRow | null,
    userId?: string | null,
  ): Promise<void> {
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action,
      entity: ENTITY,
      recordId: id,
      oldValue,
      newValue,
      userId: userId ?? null,
    });
  }
}
