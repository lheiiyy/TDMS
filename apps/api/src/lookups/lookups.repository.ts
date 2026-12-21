import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { BaseRepository } from '../database/base.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

export interface LookupRow {
  id: string;
  category: string;
  value: string;
  label: string;
  sort_order: number;
  is_system: boolean;
  is_active: boolean;
  row_version: number;
}

/** The columns a caller may see (no star). */
export const LOOKUP_COLUMNS = [
  'id',
  'category',
  'value',
  'label',
  'sort_order',
  'is_system',
  'is_active',
  'row_version',
] as const;

const SELECT = LOOKUP_COLUMNS.map((c) => `"${c}"`).join(', ');

/** The only place with SQL on `lookups` (layers). */
@Injectable()
export class LookupsRepository extends BaseRepository {
  /** Reads one row and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<LookupRow | null> {
    assertTransaction(tx, 'LookupsRepository.getForUpdate');
    const rows = await tx.$queryRawUnsafe<LookupRow[]>(
      `select ${SELECT} from lookups where id = $1 for update`,
      id,
    );
    return rows[0] ?? null;
  }

  /** Every column of the row (for the delete snapshot in history), locked until the transaction ends. */
  async getFullForUpdate(tx: Transaction, id: string): Promise<Record<string, unknown> | null> {
    assertTransaction(tx, 'LookupsRepository.getFullForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select * from lookups where id = $1 for update`,
      id,
    );
    return rows[0] ?? null;
  }

  /** The categories with their item counts (FS-27a read route). */
  async categories(tx: Transaction): Promise<{ category: string; items: number }[]> {
    assertTransaction(tx, 'LookupsRepository.categories');
    return tx.$queryRawUnsafe<{ category: string; items: number }[]>(
      `select category, count(*)::int as items from lookups group by category order by category`,
    );
  }

  async listByCategory(
    tx: Transaction,
    category: string,
    activeOnly: boolean,
  ): Promise<LookupRow[]> {
    assertTransaction(tx, 'LookupsRepository.listByCategory');
    return tx.$queryRawUnsafe<LookupRow[]>(
      `select ${SELECT} from lookups where category = $1 and ($2::boolean = false or is_active)
       order by sort_order, id`,
      category,
      activeOnly,
    );
  }

  /** New items are never system items (system items come from the seed). A taken (category, value) gives VALIDATION. */
  async insert(
    tx: Transaction,
    row: Pick<LookupRow, 'id' | 'category' | 'value' | 'label' | 'sort_order'>,
    userId: string | null,
  ): Promise<LookupRow> {
    assertTransaction(tx, 'LookupsRepository.insert');
    const rows = await tx.$queryRawUnsafe<LookupRow[]>(
      `insert into lookups (id, category, value, label, sort_order, is_system, created_by, updated_by)
       values ($1, $2, $3, $4, $5, false, $6, $6)
       on conflict (category, value) do nothing
       returning ${SELECT}`,
      row.id,
      row.category,
      row.value,
      row.label,
      row.sort_order,
      userId,
    );
    if (!rows[0])
      throw errors.validation([
        {
          path: 'value',
          code: 'DUPLICATE',
          message: 'This value already exists in the category.',
        },
      ]);
    return rows[0];
  }

  /** Optimistic update: row_version +1, CONFLICT with the current row when stale. */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: { label?: string; sort_order?: number; is_active?: boolean },
    userId: string | null,
  ): Promise<LookupRow> {
    const row = await this.updateVersioned(
      tx,
      'lookups',
      id,
      expectedVersion,
      { ...changes, updated_by: userId },
      LOOKUP_COLUMNS,
    );
    // The database clock stamps the change; a repository never reads the application clock.
    await tx.$executeRawUnsafe(`update lookups set updated_at = now() where id = $1`, id);
    return row as unknown as LookupRow;
  }

  /** Physical delete, only at the version the caller read. Returns false when the row changed. */
  async deleteAt(tx: Transaction, id: string, expectedVersion: number): Promise<boolean> {
    assertTransaction(tx, 'LookupsRepository.deleteAt');
    const n = await tx.$executeRawUnsafe(
      `delete from lookups where id = $1 and row_version = $2 and not is_system`,
      id,
      expectedVersion,
    );
    return n === 1;
  }
}
