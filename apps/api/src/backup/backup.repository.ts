import { Inject, Injectable } from '@nestjs/common';
import pg from 'pg';
import { BACKUP_DATABASE_URL } from './backup.config.js';

/** Rows are read from a server-side cursor in batches of this size, so a large table never sits in memory at once. */
export const BATCH_ROWS = 1000;

/** What a backup reads inside one read-only snapshot (REPEATABLE READ: every table is seen at the same moment). */
export interface SnapshotReader {
  /** The latest applied migration version (the schema version recorded in the manifest). */
  schemaVersion(): Promise<string>;
  /** Every base table of `public` except the migration bookkeeping table, parents before children. */
  tables(): Promise<string[]>;
  /** The rows of one table as JSON objects (to_jsonb), in batches. */
  rows(table: string): AsyncGenerator<unknown[]>;
}

/** Quotes an identifier that came from the catalog. */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Parents before children (Kahn's order over the foreign keys; a self reference is ignored; a cycle falls back to
 * name order for what is left). Pure, so it is unit tested.
 */
export function orderTables(
  names: readonly string[],
  edges: readonly [string, string][],
): string[] {
  const left = new Set(names);
  const deps = new Map<string, Set<string>>(names.map((n) => [n, new Set<string>()]));
  for (const [child, parent] of edges)
    if (child !== parent && deps.has(child) && deps.has(parent)) deps.get(child)!.add(parent);
  const out: string[] = [];
  while (left.size > 0) {
    const ready = [...left].filter((n) => [...deps.get(n)!].every((p) => !left.has(p))).sort();
    const next = ready.length > 0 ? ready : [...left].sort();
    for (const n of next) {
      out.push(n);
      left.delete(n);
    }
  }
  return out;
}

/**
 * The only code that reads the whole database for a backup (FS-26). It uses the `pg` driver directly, on its own
 * connection, in one read-only REPEATABLE READ transaction. It never writes.
 */
@Injectable()
export class BackupRepository {
  constructor(@Inject(BACKUP_DATABASE_URL) private readonly databaseUrl: string | undefined) {}

  async readSnapshot<T>(fn: (reader: SnapshotReader) => Promise<T>): Promise<T> {
    if (!this.databaseUrl) throw new Error('DATABASE_URL is not set.');
    const client = new pg.Client({ connectionString: this.databaseUrl });
    await client.connect();
    try {
      await client.query('begin isolation level repeatable read read only');
      const reader: SnapshotReader = {
        schemaVersion: async () => {
          const r = await client.query<{ v: string | null }>('select max(version) as v from _meta');
          if (!r.rows[0]?.v) throw new Error('No migration is recorded.');
          return r.rows[0].v;
        },
        tables: async () => {
          const names = await client.query<{ name: string }>(
            `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relispartition = false
                and c.relname <> '_meta' order by c.relname`,
          );
          const fks = await client.query<{ child: string; parent: string }>(
            `select cc.relname as child, pc.relname as parent from pg_constraint k
               join pg_class cc on cc.oid = k.conrelid join pg_class pc on pc.oid = k.confrelid
               join pg_namespace n on n.oid = cc.relnamespace
              where k.contype = 'f' and n.nspname = 'public'`,
          );
          return orderTables(
            names.rows.map((r) => r.name),
            fks.rows.map((r) => [r.child, r.parent] as [string, string]),
          );
        },
        rows: async function* (table: string) {
          const cursor = 'backup_cursor';
          await client.query(
            `declare ${cursor} no scroll cursor for select to_jsonb(t) as r from ${quoteIdent(table)} t order by t.ctid`,
          );
          try {
            for (;;) {
              const batch = await client.query<{ r: unknown }>(
                `fetch ${BATCH_ROWS} from ${cursor}`,
              );
              if (batch.rows.length === 0) break;
              yield batch.rows.map((x) => x.r);
            }
          } finally {
            await client.query(`close ${cursor}`);
          }
        },
      };
      const result = await fn(reader);
      await client.query('commit');
      return result;
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      await client.end();
    }
  }
}
