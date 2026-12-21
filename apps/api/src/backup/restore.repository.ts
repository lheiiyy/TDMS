import { Injectable } from '@nestjs/common';
import pg from 'pg';
import { quoteIdent } from './backup.repository.js';

const INSERT_BATCH = 500;

/** One restored row group: the rows of one table, in file order. */
export interface RestoreBatch {
  table: string;
  rows: unknown[];
}

/**
 * Restores into a database that the migration runner has already built (FS-26 request item 3). It is given the
 * connection string of the target by the caller and never reads DATABASE_URL, so it cannot reach the main
 * database by accident. The role must be a superuser: the restore sets `session_replication_role = replica` for
 * its own transaction, so the foreign keys and the append-only triggers do not fire during the load.
 */
@Injectable()
export class RestoreRepository {
  async schemaVersion(targetUrl: string): Promise<string | null> {
    return this.withClient(targetUrl, async (c) => {
      const r = await c.query<{ v: string | null }>('select max(version) as v from _meta');
      return r.rows[0]?.v ?? null;
    });
  }

  /** The row count of each table in `tables`. */
  async countRows(targetUrl: string, tables: readonly string[]): Promise<Record<string, number>> {
    return this.withClient(targetUrl, async (c) => {
      const out: Record<string, number> = {};
      for (const t of tables) {
        const r = await c.query<{ n: string }>(`select count(*) as n from ${quoteIdent(t)}`);
        out[t] = Number(r.rows[0]!.n);
      }
      return out;
    });
  }

  /** Every base table of `public` except the migration bookkeeping table. */
  async tables(targetUrl: string): Promise<string[]> {
    return this.withClient(targetUrl, async (c) => {
      const r = await c.query<{ name: string }>(
        `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relispartition = false
            and c.relname <> '_meta' order by c.relname`,
      );
      return r.rows.map((x) => x.name);
    });
  }

  /**
   * Empties every table, then loads the batches, in one transaction (all or nothing). Identity sequences are set
   * after the load so the next generated id follows the highest restored id.
   */
  async restore(
    targetUrl: string,
    tables: readonly string[],
    batches: AsyncIterable<RestoreBatch>,
  ): Promise<void> {
    await this.withClient(targetUrl, async (c) => {
      await c.query('begin');
      try {
        await c.query('set local session_replication_role = replica');
        if (tables.length > 0)
          await c.query(`truncate ${tables.map(quoteIdent).join(', ')} restart identity cascade`);
        for await (const b of batches) {
          if (!tables.includes(b.table))
            throw new Error('The backup holds a table that is not in the manifest.');
          for (let i = 0; i < b.rows.length; i += INSERT_BATCH) {
            const part = JSON.stringify(b.rows.slice(i, i + INSERT_BATCH));
            await c.query(
              `insert into ${quoteIdent(b.table)} overriding system value
                 select * from jsonb_populate_recordset(null::${quoteIdent(b.table)}, $1::jsonb)`,
              [part],
            );
          }
        }
        const ids = await c.query<{ t: string; col: string }>(
          `select c.relname as t, a.attname as col from pg_attribute a join pg_class c on c.oid = a.attrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and a.attidentity <> '' and not a.attisdropped and c.relkind = 'r'`,
        );
        for (const { t, col } of ids.rows) {
          if (!tables.includes(t)) continue;
          await c.query(
            `select setval(pg_get_serial_sequence($1, $2), coalesce(max(${quoteIdent(col)}), 1), max(${quoteIdent(col)}) is not null)
               from ${quoteIdent(t)}`,
            [quoteIdent(t), col],
          );
        }
        await c.query('commit');
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      }
    });
  }

  private async withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  }
}
