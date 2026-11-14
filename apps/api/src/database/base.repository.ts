import { errors, scope as scopes } from '@tdms/shared';
import { assertTransaction, type Transaction } from './transaction.js';

const IDENT = /^[a-z][a-z0-9_]*$/;

function ident(name: string, what: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid ${what} name.`);
  return `"${name}"`;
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
   * filter; the narrower scopes arrive with FS-18. Only `readableColumns` are returned (no default, no
   * star). Rows come in a stable order by id; `limit` is 1 to 200.
   */
  protected async list(
    tx: Transaction,
    table: string,
    scope: scopes.Scope,
    readableColumns: readonly string[],
    options: { limit?: number; offset?: number } = {},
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
    return tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${readable} from ${ident(table, 'table')} order by "id" limit $1 offset $2`,
      limit,
      offset,
    );
  }

  protected async updateVersioned(
    tx: Transaction,
    table: string,
    id: string,
    expectedVersion: number,
    changes: Record<string, unknown>,
    readableColumns: readonly string[],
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
    const t = ident(table, 'table');
    const sets = columns.map((c, i) => `${ident(c, 'column')} = $${i + 1}`).join(', ');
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
