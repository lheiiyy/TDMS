import { errors, scope as scopes, type masterData } from '@tdms/shared';
import { BaseRepository } from '../database/base.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/**
 * The columns every FS-29 master data record has, as the API returns them (API-CONTRACT section 1.5: listed
 * fields only, no star). Each entity adds its own fields (DATA-MODEL; plan S1).
 */
export interface MasterRecordRow {
  id: string;
  name: string;
  status: masterData.MasterStatus;
  row_version: number;
  created_at: string;
  updated_at: string;
  /** Short name of the user who made the last change (for CONFLICT `current`, API-CONTRACT section 2.2). */
  updated_by_name: string | null;
}

/** The table of one entity: its name and its own columns after `id` (`name` first). */
export interface MasterTable {
  readonly table: string;
  readonly fields: readonly string[];
  /** Fields that are SQL `date` columns: written with a `::date` cast, read as yyyy-mm-dd (locations). */
  readonly dateFields?: readonly string[];
  /**
   * A column inside which the active name is unique (locations: `brand_id`). Without it the name is
   * unique among all active records of the table.
   */
  readonly nameGroup?: string;
}

const IDENT = /^[a-z][a-z0-9_]*$/;
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));

/**
 * Shared repository of the FS-29 master data tables (regions, positions, stations, training programs):
 * the FS-28 brands repository in one place, so the entities cannot drift apart. The only SQL on those
 * tables (layers). Built on the FS-09 base repository: versioned update with one UPDATE that also stamps
 * `updated_at` (plan S9); a taken active name (any case) gives VALIDATION on `name`. No delete (FS-24).
 * Master data is organisation-wide: it has no owner and no store column, so only the `all` scope applies.
 */
export abstract class MasterRecordRepository<Row extends MasterRecordRow> extends BaseRepository {
  private readonly table: string;
  private readonly fields: readonly string[];
  /** Every column a caller may see (no private column exists on these tables). */
  private readonly readable: readonly string[];
  private readonly select: string;
  private readonly from: string;
  private readonly dateFields: readonly string[];
  private readonly nameGroup: string | null;

  protected constructor(spec: MasterTable) {
    super();
    for (const c of [spec.table, ...spec.fields, ...(spec.dateFields ?? []), spec.nameGroup ?? 'x'])
      if (!IDENT.test(c)) throw new Error('Invalid master data column or table name.');
    if (spec.fields[0] !== 'name') throw new Error('The first field of a master record is name.');
    this.table = spec.table;
    this.fields = spec.fields;
    this.dateFields = spec.dateFields ?? [];
    this.nameGroup = spec.nameGroup ?? null;
    this.readable = [
      'id',
      ...spec.fields,
      'status',
      'row_version',
      'created_at',
      'updated_at',
      'updated_by',
    ];
    this.select = [
      't.id',
      ...spec.fields.map((f) => `t.${f}`),
      't.status',
      't.row_version',
      't.created_at',
      't.updated_at',
      'u.short_name as updated_by_name',
    ].join(', ');
    this.from = `${spec.table} t left join users u on u.id = t.updated_by`;
  }

  private toRow(r: Record<string, unknown>): Row {
    const out: Record<string, unknown> = { id: r.id };
    for (const f of this.fields) {
      const v = r[f];
      out[f] = this.dateFields.includes(f) && v instanceof Date ? v.toISOString().slice(0, 10) : v;
    }
    out.status = r.status;
    out.row_version = r.row_version;
    out.created_at = iso(r.created_at);
    out.updated_at = iso(r.updated_at);
    out.updated_by_name = (r.updated_by_name as string | null | undefined) ?? null;
    return out as unknown as Row;
  }

  private assertAllScope(scope: scopes.Scope): void {
    scopes.assertScope(scope);
    if (scope.kind !== 'all')
      throw new Error(
        `${this.table} has no owner or store column; only the all scope can be applied.`,
      );
  }

  /** Maps the active-name unique index to VALIDATION on `name`; anything else is rethrown. */
  private duplicate(e: unknown): never {
    const text = `${String((e as { message?: unknown })?.message)} ${JSON.stringify((e as { meta?: unknown })?.meta ?? null)}`;
    if (text.includes(`${this.table}_name_active_unique`))
      throw errors.validation([{ path: 'name', code: 'VALUE', message: 'Already in use.' }]);
    throw e;
  }

  /**
   * One page in id order (cursor mode, API-CONTRACT section 6.1): rows with an id after `after`, filtered
   * by status unless `status` is `all`. Returns at most `limit` rows.
   */
  async listPage(
    tx: Transaction,
    scope: scopes.Scope,
    options: { status: masterData.MasterStatus | 'all'; after: string | null; limit: number },
  ): Promise<Row[]> {
    this.assertAllScope(scope);
    assertTransaction(tx, `${this.table}.listPage`);
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 201)
      throw new Error('listPage needs a limit of 1 to 201.');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${this.select} from ${this.from}
       where ($1::text = 'all' or t.status = $1) and ($2::text is null or t.id > $2)
       order by t.id limit $3`,
      options.status,
      options.after,
      options.limit,
    );
    return rows.map((r) => this.toRow(r));
  }

  /** One record by id inside the scope, or null (missing and out of scope look the same). */
  async findById(tx: Transaction, scope: scopes.Scope, id: string): Promise<Row | null> {
    this.assertAllScope(scope);
    const found = await this.findInScope(tx, this.table, id, scope, this.readable);
    if (!found) return null;
    const by = found.updated_by as string | null;
    const names = by
      ? await tx.$queryRawUnsafe<{ short_name: string }[]>(
          `select short_name from users where id = $1`,
          by,
        )
      : [];
    return this.toRow({ ...found, updated_by_name: names[0]?.short_name ?? null });
  }

  /** Reads one record and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<Row | null> {
    assertTransaction(tx, `${this.table}.getForUpdate`);
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${this.select} from ${this.from} where t.id = $1 for update of t`,
      id,
    );
    return rows[0] ? this.toRow(rows[0]) : null;
  }

  /**
   * Is the name used by another active record, without regard to case (plan S9)? For a table with a
   * `nameGroup` (locations: the brand) the name is compared only inside that group, so `group` is required.
   */
  async activeNameTaken(
    tx: Transaction,
    name: string,
    exceptId: string | null,
    group?: unknown,
  ): Promise<boolean> {
    assertTransaction(tx, `${this.table}.activeNameTaken`);
    if (this.nameGroup === null) {
      const rows = await tx.$queryRawUnsafe<unknown[]>(
        `select 1 from ${this.table} where lower(name) = lower($1) and status = 'active'
         and ($2::text is null or id <> $2) limit 1`,
        name,
        exceptId,
      );
      return rows.length > 0;
    }
    if (typeof group !== 'string') throw new Error(`${this.table}: the name group is required.`);
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from ${this.table} where lower(name) = lower($1) and status = 'active'
       and ${this.nameGroup} = $3 and ($2::text is null or id <> $2) limit 1`,
      name,
      exceptId,
      group,
    );
    return rows.length > 0;
  }

  /** A new record is active at row_version 1. A taken active name gives VALIDATION. */
  async insert(
    tx: Transaction,
    row: { id: string } & Record<string, unknown>,
    userId: string | null,
  ): Promise<Row> {
    assertTransaction(tx, `${this.table}.insert`);
    const values = this.fields.map((f) => (row[f] === undefined ? null : row[f]));
    const marks = this.fields
      .map((f, i) => `$${i + 2}${this.dateFields.includes(f) ? '::date' : ''}`)
      .join(', ');
    const by = this.fields.length + 2;
    try {
      await tx.$executeRawUnsafe(
        `insert into ${this.table} (id, ${this.fields.join(', ')}, created_by, updated_by)
         values ($1, ${marks}, $${by}, $${by})`,
        row.id,
        ...values,
        userId,
      );
    } catch (e) {
      this.duplicate(e);
    }
    return (await this.getForUpdate(tx, row.id))!;
  }

  /**
   * Optimistic update through `updateVersioned`: row_version +1 and `updated_at` stamped by the database
   * in the same UPDATE; CONFLICT with the current row when stale. Only the entity's own fields and status
   * can change.
   */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: Record<string, unknown>,
    userId: string | null,
  ): Promise<Row> {
    for (const k of Object.keys(changes))
      if (k !== 'status' && !this.fields.includes(k))
        throw new Error(`${this.table}: ${k} is not an editable column.`);
    try {
      await this.updateVersioned(
        tx,
        this.table,
        id,
        expectedVersion,
        { ...changes, updated_by: userId },
        this.readable,
        { stampUpdatedAt: true },
      );
    } catch (e) {
      this.duplicate(e);
    }
    return (await this.getForUpdate(tx, id))!;
  }
}
