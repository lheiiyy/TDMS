import { Injectable } from '@nestjs/common';
import { errors, scope as scopes, type masterData } from '@tdms/shared';
import { BaseRepository } from '../../database/base.repository.js';
import { assertTransaction, type Transaction } from '../../database/transaction.js';

/** The brand as the API returns it (API-CONTRACT section 1.5: listed fields only, no star). */
export interface BrandRow {
  id: string;
  code: string;
  name: string;
  colour: string | null;
  status: masterData.BrandStatus;
  row_version: number;
  created_at: string;
  updated_at: string;
  /** Short name of the user who made the last change (for CONFLICT `current`, API-CONTRACT section 2.2). */
  updated_by_name: string | null;
}

/** The table columns a caller may see. */
export const BRAND_COLUMNS = [
  'id',
  'code',
  'name',
  'colour',
  'status',
  'row_version',
  'created_at',
  'updated_at',
  'updated_by',
] as const;

const TABLE = 'brands';
const SELECT = `b.id, b.code, b.name, b.colour, b.status, b.row_version, b.created_at, b.updated_at,
  u.short_name as updated_by_name`;
const FROM = `brands b left join users u on u.id = b.updated_by`;

type RawRow = Omit<BrandRow, 'created_at' | 'updated_at'> & {
  created_at: Date | string;
  updated_at: Date | string;
};

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : v);
const toRow = (r: RawRow): BrandRow => ({
  id: r.id,
  code: r.code,
  name: r.name,
  colour: r.colour,
  status: r.status,
  row_version: r.row_version,
  created_at: iso(r.created_at),
  updated_at: iso(r.updated_at),
  updated_by_name: r.updated_by_name ?? null,
});

/** Brands are organisation-wide master data: they have no owner and no store column, so only `all` applies. */
function assertAllScope(scope: scopes.Scope): void {
  scopes.assertScope(scope);
  if (scope.kind !== 'all')
    throw new Error('brands has no owner or store column; only the all scope can be applied.');
}

/** Maps a unique-index violation to VALIDATION on the field it names; anything else is rethrown. */
function duplicate(e: unknown): never {
  const text = `${String((e as { message?: unknown })?.message)} ${JSON.stringify((e as { meta?: unknown })?.meta ?? null)}`;
  if (text.includes('brands_code_unique'))
    throw errors.validation([{ path: 'code', code: 'VALUE', message: 'Already in use.' }]);
  if (text.includes('brands_name_active_unique'))
    throw errors.validation([{ path: 'name', code: 'VALUE', message: 'Already in use.' }]);
  throw e;
}

/** The only place with SQL on `brands` (layers). Built on the FS-09 base repository. */
@Injectable()
export class BrandsRepository extends BaseRepository {
  /**
   * One page of brands in id order (cursor mode, API-CONTRACT section 6.1): rows with an id after `after`,
   * filtered by status unless `status` is `all`. Returns at most `limit` rows.
   */
  async listPage(
    tx: Transaction,
    scope: scopes.Scope,
    options: { status: masterData.BrandStatus | 'all'; after: string | null; limit: number },
  ): Promise<BrandRow[]> {
    assertAllScope(scope);
    assertTransaction(tx, 'BrandsRepository.listPage');
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 201)
      throw new Error('listPage needs a limit of 1 to 201.');
    const rows = await tx.$queryRawUnsafe<RawRow[]>(
      `select ${SELECT} from ${FROM}
       where ($1::text = 'all' or b.status = $1) and ($2::text is null or b.id > $2)
       order by b.id limit $3`,
      options.status,
      options.after,
      options.limit,
    );
    return rows.map(toRow);
  }

  /** One brand by id inside the scope, or null (missing and out of scope look the same). */
  async findById(tx: Transaction, scope: scopes.Scope, id: string): Promise<BrandRow | null> {
    assertAllScope(scope);
    const found = await this.findInScope(tx, TABLE, id, scope, BRAND_COLUMNS);
    if (!found) return null;
    return this.withName(tx, found);
  }

  /** Reads one brand and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<BrandRow | null> {
    assertTransaction(tx, 'BrandsRepository.getForUpdate');
    const rows = await tx.$queryRawUnsafe<RawRow[]>(
      `select ${SELECT} from ${FROM} where b.id = $1 for update of b`,
      id,
    );
    return rows[0] ? toRow(rows[0]) : null;
  }

  /** Is the code taken (without regard to case) by any brand, active or not? */
  async codeTaken(tx: Transaction, code: string): Promise<boolean> {
    assertTransaction(tx, 'BrandsRepository.codeTaken');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from brands where lower(code) = lower($1) limit 1`,
      code,
    );
    return rows.length > 0;
  }

  /** Is the name used by another active brand, without regard to case (FS-29 S9, migration 0010)? */
  async activeNameTaken(tx: Transaction, name: string, exceptId: string | null): Promise<boolean> {
    assertTransaction(tx, 'BrandsRepository.activeNameTaken');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from brands where lower(name) = lower($1) and status = 'active' and ($2::text is null or id <> $2) limit 1`,
      name,
      exceptId,
    );
    return rows.length > 0;
  }

  /** A new brand is active at row_version 1. A taken code or active name gives VALIDATION. */
  async insert(
    tx: Transaction,
    row: { id: string; code: string; name: string; colour: string | null },
    userId: string | null,
  ): Promise<BrandRow> {
    assertTransaction(tx, 'BrandsRepository.insert');
    try {
      await tx.$executeRawUnsafe(
        `insert into brands (id, code, name, colour, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        row.id,
        row.code,
        row.name,
        row.colour,
        userId,
      );
    } catch (e) {
      duplicate(e);
    }
    return (await this.getForUpdate(tx, row.id))!;
  }

  /**
   * Optimistic update through `updateVersioned`: row_version +1, CONFLICT with the current row when stale.
   * `code` is never a change (permanent; the database refuses it as well).
   */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: { name?: string; colour?: string | null; status?: masterData.BrandStatus },
    userId: string | null,
  ): Promise<BrandRow> {
    try {
      await this.updateVersioned(
        tx,
        TABLE,
        id,
        expectedVersion,
        { ...changes, updated_by: userId },
        BRAND_COLUMNS,
        // One UPDATE (FS-29 S9): the database clock stamps updated_at; a repository never reads the application clock.
        { stampUpdatedAt: true },
      );
    } catch (e) {
      duplicate(e);
    }
    return (await this.getForUpdate(tx, id))!;
  }

  private async withName(tx: Transaction, found: Record<string, unknown>): Promise<BrandRow> {
    const by = found.updated_by as string | null;
    const names = by
      ? await tx.$queryRawUnsafe<{ short_name: string }[]>(
          `select short_name from users where id = $1`,
          by,
        )
      : [];
    return toRow({
      ...(found as unknown as RawRow),
      updated_by_name: names[0]?.short_name ?? null,
    });
  }
}
