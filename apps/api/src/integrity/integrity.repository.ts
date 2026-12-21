import { Injectable } from '@nestjs/common';
import { integrityRules } from '@tdms/shared';
import type { Transaction } from '../database/transaction.js';

/** Quotes an identifier that came from the catalog. */
function q(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

interface ForeignKey {
  name: string;
  child: string;
  childCols: string[];
  parent: string;
  parentCols: string[];
}

/** Polymorphic references the schema holds without a foreign key: (table, type column, id column). FS-25 files are the orphan report's. */
const POLYMORPHIC: readonly { table: string; typeCol: string; idCol: string }[] = [
  { table: 'reassignment_queue', typeCol: 'source_type', idCol: 'source_id' },
  { table: 'approval_requests', typeCol: 'subject_type', idCol: 'subject_id' },
  { table: 'email_log', typeCol: 'record_type', idCol: 'record_id' },
];

export interface DefectScan {
  total: number;
  entries: integrityRules.IntegrityEntry[];
}

const LIMIT = integrityRules.REPORT_LIMIT;

/**
 * The read queries of the integrity job (FS-26 request item 4). Every method only reads; nothing here changes a
 * row. Identifiers come from the database catalog and are quoted; no value comes from a request.
 */
@Injectable()
export class IntegrityRepository {
  private async foreignKeys(tx: Transaction): Promise<ForeignKey[]> {
    const rows = await tx.$queryRawUnsafe<
      { name: string; child: string; child_cols: string[]; parent: string; parent_cols: string[] }[]
    >(
      `select k.conname as name, cc.relname as child, pc.relname as parent,
              array(select a.attname::text from unnest(k.conkey) with ordinality u(n, i)
                      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i) as child_cols,
              array(select a.attname::text from unnest(k.confkey) with ordinality u(n, i)
                      join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by u.i) as parent_cols
         from pg_constraint k
         join pg_class cc on cc.oid = k.conrelid
         join pg_class pc on pc.oid = k.confrelid
         join pg_namespace n on n.oid = cc.relnamespace
        where k.contype = 'f' and n.nspname = 'public' order by cc.relname, k.conname`,
    );
    return rows.map((r) => ({
      name: r.name,
      child: r.child,
      childCols: r.child_cols,
      parent: r.parent,
      parentCols: r.parent_cols,
    }));
  }

  /** Rows whose foreign key points at nothing (the database normally refuses these; this finds what got past it). */
  async orphanForeignKeys(tx: Transaction): Promise<DefectScan> {
    const entries: integrityRules.IntegrityEntry[] = [];
    let total = 0;
    for (const fk of await this.foreignKeys(tx)) {
      const notNull = fk.childCols.map((c) => `c.${q(c)} is not null`).join(' and ');
      const join = fk.childCols
        .map((c, i) => `p.${q(fk.parentCols[i]!)} = c.${q(c)}`)
        .join(' and ');
      const where = `${notNull} and not exists (select 1 from ${q(fk.parent)} p where ${join})`;
      const n = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `select count(*) as n from ${q(fk.child)} c where ${where}`,
      );
      const found = Number(n[0]!.n);
      if (found === 0) continue;
      total += found;
      const sample = await tx.$queryRawUnsafe<{ ref: string }[]>(
        `select coalesce(to_jsonb(c)->>'id', c.ctid::text) as ref from ${q(fk.child)} c where ${where} order by 1 limit ${LIMIT}`,
      );
      for (const s of sample)
        entries.push({
          ref: `${fk.child} ${s.ref}`,
          detail: `${fk.child}(${fk.childCols.join(',')}) -> ${fk.parent}(${fk.parentCols.join(',')}) points at nothing`,
        });
    }
    return { total, entries: entries.slice(0, LIMIT) };
  }

  /**
   * The polymorphic owner, subject and record references. A type that matches a table (its name, or the name plus
   * `s`) with an `id` column is checked; any other type is returned in `unchecked`.
   */
  async orphanPolymorphic(tx: Transaction): Promise<DefectScan & { unchecked: string[] }> {
    const tables = new Set(
      (
        await tx.$queryRawUnsafe<{ t: string }[]>(
          `select table_name as t from information_schema.columns
            where table_schema = 'public' and column_name = 'id'`,
        )
      ).map((r) => r.t),
    );
    const entries: integrityRules.IntegrityEntry[] = [];
    const unchecked: string[] = [];
    let total = 0;
    for (const p of POLYMORPHIC) {
      const types = await tx.$queryRawUnsafe<{ t: string }[]>(
        `select distinct ${q(p.typeCol)} as t from ${q(p.table)} where ${q(p.typeCol)} is not null order by 1`,
      );
      for (const { t } of types) {
        const target = [t, `${t}s`].find((x) => tables.has(x));
        if (!target) {
          unchecked.push(t);
          continue;
        }
        const where = `r.${q(p.typeCol)} = $1 and r.${q(p.idCol)} is not null
           and not exists (select 1 from ${q(target)} x where x.id::text = r.${q(p.idCol)})`;
        const n = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `select count(*) as n from ${q(p.table)} r where ${where}`,
          t,
        );
        const found = Number(n[0]!.n);
        if (found === 0) continue;
        total += found;
        const sample = await tx.$queryRawUnsafe<{ ref: string }[]>(
          `select coalesce(to_jsonb(r)->>'id', r.ctid::text) as ref from ${q(p.table)} r where ${where} order by 1 limit ${LIMIT}`,
          t,
        );
        for (const s of sample)
          entries.push({
            ref: `${p.table} ${s.ref}`,
            detail: `${p.table}.${p.idCol} (${t}) points at no ${target} row`,
          });
      }
    }
    return { total, entries: entries.slice(0, LIMIT), unchecked };
  }

  async statusHistoryRows(tx: Transaction): Promise<integrityRules.StatusHistoryRow[]> {
    return tx.$queryRaw<integrityRules.StatusHistoryRow[]>`
      select id, entity, record_id, from_status, to_status
        from status_history order by entity, record_id, id`;
  }

  /** Audit ids as numbers (AUD-nnnnnn), for the sequence gap check. */
  async auditNumbers(tx: Transaction): Promise<number[]> {
    const rows = await tx.$queryRaw<{ n: number }[]>`
      select substr(id, 5)::int as n from audit_log order by 1`;
    return rows.map((r) => r.n);
  }

  /** Records that have a status history row but no audit row at all. */
  async historyWithoutAudit(tx: Transaction): Promise<DefectScan> {
    const total = await tx.$queryRaw<{ n: bigint }[]>`
      select count(*) as n from (select distinct h.entity, h.record_id from status_history h
        where not exists (select 1 from audit_log a where a.record_id = h.record_id)) x`;
    const sample = await tx.$queryRawUnsafe<{ entity: string; record_id: string }[]>(
      `select distinct h.entity, h.record_id from status_history h
        where not exists (select 1 from audit_log a where a.record_id = h.record_id)
        order by 1, 2 limit ${LIMIT}`,
    );
    return {
      total: Number(total[0]!.n),
      entries: sample.map((s) => ({
        ref: `${s.entity} ${s.record_id}`,
        detail: 'the record has a status history row but no audit row',
      })),
    };
  }

  /** Records whose row_version is above 1 (so they were changed) but that have no audit row at all. */
  async changedWithoutAudit(tx: Transaction): Promise<DefectScan> {
    const tables = await tx.$queryRawUnsafe<{ t: string }[]>(
      `select a.table_name as t from information_schema.columns a
         join information_schema.columns b on b.table_schema = a.table_schema and b.table_name = a.table_name
         join information_schema.tables x on x.table_schema = a.table_schema and x.table_name = a.table_name
        where a.table_schema = 'public' and a.column_name = 'id' and b.column_name = 'row_version'
          and x.table_type = 'BASE TABLE' order by 1`,
    );
    const entries: integrityRules.IntegrityEntry[] = [];
    let total = 0;
    for (const { t } of tables) {
      const where = `r.row_version > 1 and not exists (select 1 from audit_log a where a.record_id = r.id::text)`;
      const n = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `select count(*) as n from ${q(t)} r where ${where}`,
      );
      const found = Number(n[0]!.n);
      if (found === 0) continue;
      total += found;
      const sample = await tx.$queryRawUnsafe<{ id: string }[]>(
        `select r.id::text as id from ${q(t)} r where ${where} order by 1 limit ${LIMIT}`,
      );
      for (const s of sample)
        entries.push({
          ref: `${t} ${s.id}`,
          detail: 'row_version is above 1 but the record has no audit row',
        });
    }
    return { total, entries: entries.slice(0, LIMIT) };
  }
}
