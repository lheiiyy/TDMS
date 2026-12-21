import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter, type FieldChange } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { LookupReferenceCheck } from './lookup-reference-check.port.js';
import { LookupsRepository, type LookupRow } from './lookups.repository.js';

const ENTITY = 'lookups';
const RULE = 'ENT-003';
const TEXT = /^[^\u0000-\u001f]{1,200}$/;
const NOT_BLANK = /\S/;
const INT32_MAX = 2147483647;

function text(v: unknown): boolean {
  return typeof v === 'string' && TEXT.test(v) && NOT_BLANK.test(v);
}
function sortOk(v: number): boolean {
  return Number.isInteger(v) && v >= -INT32_MAX - 1 && v <= INT32_MAX;
}

export interface AddLookupInput {
  category: string;
  value: string;
  label: string;
  sortOrder?: number;
  userId?: string | null;
}
export interface EditLookupInput {
  id: string;
  rowVersion: number;
  label?: string;
  sortOrder?: number;
  userId?: string | null;
}
export interface LookupRef {
  id: string;
  rowVersion: number;
  userId?: string | null;
}

function field(path: string, message: string): { path: string; code: string; message: string } {
  return { path, code: 'FORMAT', message };
}

/**
 * LookupService (FS-11 PR 1, DATA-MODEL ENT-003). A system item is locked: it cannot be edited,
 * deactivated or deleted (LOCKED), and `is_system` is never editable. A referenced item cannot be
 * deleted (BLOCKED_BY_RULE) but can be deactivated. Delete is physical, only for an unreferenced
 * non-system row, and the full old row is saved in record_history in the same transaction so a
 * later recycle-bin slice can restore it. Every change writes its audit row and history in the same
 * transaction; a stale row_version gives CONFLICT.
 */
@Injectable()
export class LookupService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: LookupsRepository,
    private readonly refs: LookupReferenceCheck,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
  ) {}

  /** The categories with their item counts (read only). */
  async categories(): Promise<{ category: string; items: number }[]> {
    return this.uow.run((tx) => this.repo.categories(tx));
  }

  /** Items of a category by sort order; inactive items only when `activeOnly` is false. */
  async list(category: string, activeOnly = true): Promise<LookupRow[]> {
    if (!text(category)) throw errors.validation([field('category', 'Required.')]);
    return this.uow.run((tx) => this.repo.listByCategory(tx, category, activeOnly));
  }

  async add(input: AddLookupInput): Promise<LookupRow> {
    const problems = [];
    if (!text(input.category)) problems.push(field('category', 'Required, up to 200 characters.'));
    if (!text(input.value)) problems.push(field('value', 'Required, up to 200 characters.'));
    if (!text(input.label)) problems.push(field('label', 'Required, up to 200 characters.'));
    if (input.sortOrder !== undefined && !sortOk(input.sortOrder))
      problems.push(
        field('sortOrder', 'Must be a whole number between -2147483648 and 2147483647.'),
      );
    if (problems.length > 0) throw errors.validation(problems);
    return this.uow.run(async (tx) => {
      const saved = await this.repo.insert(
        tx,
        {
          id: await this.ids.allocate('LKP', undefined, tx),
          category: input.category,
          value: input.value,
          label: input.label,
          sort_order: input.sortOrder ?? 0,
        },
        input.userId ?? null,
      );
      await this.writeAudit(tx, 'LOOKUP.ADDED', saved.id, null, saved, input.userId);
      return saved;
    });
  }

  /** Edits label and sort order only; category, value and is_system never change. */
  async edit(input: EditLookupInput): Promise<LookupRow> {
    const problems = [];
    if (input.label !== undefined && !text(input.label))
      problems.push(field('label', 'Required, up to 200 characters.'));
    if (input.sortOrder !== undefined && !sortOk(input.sortOrder))
      problems.push(
        field('sortOrder', 'Must be a whole number between -2147483648 and 2147483647.'),
      );
    if (input.label === undefined && input.sortOrder === undefined)
      problems.push(field('label', 'Send a label or a sort order.'));
    if (problems.length > 0) throw errors.validation(problems);
    return this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, input.id, input.rowVersion);
      const changes: { label?: string; sort_order?: number } = {};
      if (input.label !== undefined) changes.label = input.label;
      if (input.sortOrder !== undefined) changes.sort_order = input.sortOrder;
      const saved = await this.repo.update(
        tx,
        input.id,
        input.rowVersion,
        changes,
        input.userId ?? null,
      );
      await this.writeHistory(tx, old, saved, ['label', 'sort_order'], input.userId);
      await this.writeAudit(tx, 'LOOKUP.EDITED', saved.id, old, saved, input.userId);
      return saved;
    });
  }

  async deactivate(input: LookupRef): Promise<LookupRow> {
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
      await this.writeAudit(tx, 'LOOKUP.DEACTIVATED', saved.id, old, saved, input.userId);
      return saved;
    });
  }

  async delete(input: LookupRef): Promise<void> {
    await this.uow.run(async (tx) => {
      const old = await this.lockedFor(tx, input.id, input.rowVersion);
      if (await this.refs.isReferenced(tx, old.id))
        throw errors.blockedByRule(
          RULE,
          'A referenced item cannot be deleted; deactivate it instead.',
        );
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
      await this.writeAudit(tx, 'LOOKUP.DELETED', old.id, old, null, input.userId);
    });
  }

  /** Locks the row; NOT_FOUND, LOCKED for a system item, CONFLICT for a stale version. */
  private async lockedFor(tx: Transaction, id: string, rowVersion: number): Promise<LookupRow> {
    if (!Number.isInteger(rowVersion) || rowVersion < 1)
      throw errors.validation([field('rowVersion', 'Must be a whole number of 1 or more.')]);
    const row = await this.repo.getForUpdate(tx, id);
    if (!row) throw errors.notFound();
    if (row.is_system)
      throw errors.locked(RULE, 'A system item cannot be edited, deactivated or deleted.');
    if (row.row_version !== rowVersion) throw errors.conflict(row);
    return row;
  }

  private async writeHistory(
    tx: Transaction,
    old: LookupRow,
    now: LookupRow,
    fields: (keyof LookupRow)[],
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
    oldValue: LookupRow | null,
    newValue: LookupRow | null,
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
