import { errors, scope as scopes } from '@tdms/shared';
import { assertTransaction, type Transaction } from './transaction.js';

const IDENT = /^[a-z][a-z0-9_]*$/;

function ident(name: string, what: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid ${what} name.`);
  return `"${name}"`;
}

/** The columns a table keeps its owner and its store in, so a narrower scope can filter on them (FS-18). */
export interface ScopeColumns {
  /** Column holding the user id the record belongs to; needed for the `own` scope. */
  readonly own?: string;
  /** Column holding the location id of the record; needed for the `stores` scope. */
  readonly stores?: string;
}

/**
 * The one scope predicate for a table: list, count and find-one all use it, so they never disagree
 * (FS-18, AR-05). `all` adds nothing. A narrower scope on a table that has no matching column is refused
 * (fail closed), never widened. `firstParam` is the number of the first free parameter.
 */
function scopeClause(
  scope: scopes.Scope,
  columns: ScopeColumns | undefined,
  firstParam: number,
): { sql: string; params: unknown[] } {
  if (scope.kind === 'all') return { sql: '', params: [] };
  if (scope.kind === 'own') {
    if (!columns?.own)
      throw new Error('This table has no owner column; an own scope cannot be applied.');
    return {
      sql: `${ident(columns.own, 'scope column')} = $${firstParam}`,
      params: [scope.userId],
    };
  }
  if (!columns?.stores)
    throw new Error('This table has no store column; a stores scope cannot be applied.');
  return {
    sql: `${ident(columns.stores, 'scope column')} = any($${firstParam}::text[])`,
    params: [[...scope.locationIds]],
  };
}

/**
 * Shared repository rules (FS-09). `updateVersioned` is the one way to edit a row that has a
 * row_version (DATA-MODEL §8): the caller sends the version it read, the update applies only if the
 * row still has it, and the version goes up by exactly 1. A stale write changes nothing and gives
 * CONFLICT carrying the current record (API-CONTRACT §4). The caller must pass `readableColumns`, the
 * columns it may expose (no default, no star); the reload and the returned row use only those, so a
 * private column never reaches a response. Table and column names are identifiers
 * from code, never from a request; they are checked and quoted, and every value is a parameter.
 */
export abstract class BaseRepository {
  /**
   * The one way to list rows (FS-09 PR 3). `scope` is a required argument, so a call without it does
   * not compile, and a missing or unknown scope at runtime is refused before any query. `all` adds no
   * filter; `own` and `stores` (FS-18) filter on the `scopeColumns` the caller names. Only `readableColumns` are returned (no default, no
   * star). Rows come in a stable order by id; `limit` is 1 to 200.
   */
  protected async list(
    tx: Transaction,
    table: string,
    scope: scopes.Scope,
    readableColumns: readonly string[],
    options: { limit?: number; offset?: number; scopeColumns?: ScopeColumns } = {},
  ): Promise<Record<string, unknown>[]> {
    scopes.assertScope(scope);
    assertTransaction(tx, 'BaseRepository.list');
    if (!Array.isArray(readableColumns) || readableColumns.length === 0)
      throw new Error('list needs the list of readable columns.');
    const readable = readableColumns.map((c) => ident(c, 'readable column')).join(', ');
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200)
      throw errors.validation([
        { path: 'limit', code: 'FORMAT', message: 'Must be a whole number from 1 to 200.' },
      ]);
    if (!Number.isInteger(offset) || offset < 0)
      throw errors.validation([
        { path: 'offset', code: 'FORMAT', message: 'Must be a whole number of 0 or more.' },
      ]);
    const clause = scopeClause(scope, options.scopeColumns, 3);
    return tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${readable} from ${ident(table, 'table')}${clause.sql ? ` where ${clause.sql}` : ''} order by "id" limit $1 offset $2`,
      limit,
      offset,
      ...clause.params,
    );
  }

  /** Rows of the table inside the scope; the same predicate as `list`. */
  protected async count(
    tx: Transaction,
    table: string,
    scope: scopes.Scope,
    scopeColumns?: ScopeColumns,
  ): Promise<number> {
    scopes.assertScope(scope);
    assertTransaction(tx, 'BaseRepository.count');
    const clause = scopeClause(scope, scopeColumns, 1);
    const rows = await tx.$queryRawUnsafe<{ n: bigint }[]>(
      `select count(*) as n from ${ident(table, 'table')}${clause.sql ? ` where ${clause.sql}` : ''}`,
      ...clause.params,
    );
    return Number(rows[0]!.n);
  }

  /**
   * One row by id inside the scope, or null when it does not exist or lies outside the scope: the two
   * cases are not told apart, so the service answers NOT_FOUND for both (`requireInScope`).
   */
  protected async findInScope(
    tx: Transaction,
    table: string,
    id: string,
    scope: scopes.Scope,
    readableColumns: readonly string[],
    scopeColumns?: ScopeColumns,
  ): Promise<Record<string, unknown> | null> {
    scopes.assertScope(scope);
    assertTransaction(tx, 'BaseRepository.findInScope');
    if (!Array.isArray(readableColumns) || readableColumns.length === 0)
      throw new Error('findInScope needs the list of readable columns.');
    const readable = readableColumns.map((c) => ident(c, 'readable column')).join(', ');
    const clause = scopeClause(scope, scopeColumns, 2);
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${readable} from ${ident(table, 'table')} where "id" = $1${clause.sql ? ` and ${clause.sql}` : ''}`,
      id,
      ...clause.params,
    );
    return rows[0] ?? null;
  }

  /**
   * `options.stampUpdatedAt` (FS-29 S9) also sets `updated_at = now()` in the same UPDATE, so a table
   * with that column needs no second statement; the database clock stamps it, never the application one.
   */
  protected async updateVersioned(
    tx: Transaction,
    table: string,
    id: string,
    expectedVersion: number,
    changes: Record<string, unknown>,
    readableColumns: readonly string[],
    options: { stampUpdatedAt?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    assertTransaction(tx, 'BaseRepository.updateVersioned');
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
      throw errors.validation([
        { path: 'row_version', code: 'FORMAT', message: 'Must be a whole number of 1 or more.' },
      ]);
    if (!Array.isArray(readableColumns) || readableColumns.length === 0)
      throw new Error('updateVersioned needs the list of readable columns.');
    const readable = readableColumns.map((c) => ident(c, 'readable column')).join(', ');
    const columns = Object.keys(changes);
    if (columns.length === 0) throw new Error('updateVersioned needs at least one change.');
    if (columns.some((c) => c === 'id' || c === 'row_version'))
      throw new Error('id and row_version cannot be changed by the caller.');
    if (options.stampUpdatedAt && columns.includes('updated_at'))
      throw new Error('updated_at is stamped by the database; do not send it as well.');
    const t = ident(table, 'table');
    const sets =
      columns.map((c, i) => `${ident(c, 'column')} = $${i + 1}`).join(', ') +
      (options.stampUpdatedAt ? ', "updated_at" = now()' : '');
    const idAt = columns.length + 1;
    const verAt = columns.length + 2;
    const updated = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `update ${t} set ${sets}, row_version = row_version + 1 where id = $${idAt} and row_version = $${verAt} returning ${readable}`,
      ...columns.map((c) => changes[c]),
      id,
      expectedVersion,
    );
    if (updated[0]) return updated[0];
    const now = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${readable} from ${t} where id = $1`,
      id,
    );
    if (!now[0]) throw errors.notFound();
    throw errors.conflict(now[0]);
  }
}
