import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';
import type { CreatedRecord } from './importer.port.js';

/** The tables the FS-32 importers (and, `persons`, the FS-37 TDD team importer) write (through their owning services) and read. A fixed list, never input. */
export type MasterTable = 'brands' | 'regions' | 'locations' | 'positions' | 'stations' | 'persons';

/**
 * The only SQL of the FS-32 importers (read only; they write through the owning services, plan S3). The idempotency
 * lookup reads the committed `import_rows` (S2 A: no `legacy_ref` column on the targets).
 */
@Injectable()
export class MasterImportRepository {
  /** The record a committed import row with this key created, if that record still exists. */
  async createdRecord(
    tx: Transaction,
    legacyKey: string,
    table: MasterTable,
  ): Promise<CreatedRecord | null> {
    assertTransaction(tx, 'MasterImportRepository.createdRecord');
    const rows = await tx.$queryRawUnsafe<{ id: string }[]>(
      `select r.created_record_id as id from import_rows r
       where r.legacy_ref = $1 and r.created_record_type = $2 and r.created_record_id is not null
         and exists (select 1 from ${table} t where t.id = r.created_record_id)
       order by r.created_at limit 1`,
      legacyKey,
      table,
    );
    return rows[0] ? { type: table, id: rows[0].id } : null;
  }

  /** FS-38 (read only): the `legacy_ref` values among `refs` that an employee of one of `personIds` carries, as `ref|person` pairs. */
  async employeeRefPairs(
    tx: Transaction,
    refs: readonly string[],
    personIds: readonly string[],
  ): Promise<Set<string>> {
    assertTransaction(tx, 'MasterImportRepository.employeeRefPairs');
    if (refs.length === 0) return new Set();
    const rows = await tx.$queryRaw<{ legacy_ref: string; person_id: string }[]>`
      select legacy_ref, person_id from employees
      where legacy_ref = any(${refs as string[]}) and person_id = any(${personIds as string[]})`;
    return new Set(rows.map((r) => `${r.legacy_ref}|${r.person_id}`));
  }

  async brandByCode(tx: Transaction, code: string): Promise<{ id: string; status: string } | null> {
    assertTransaction(tx, 'MasterImportRepository.brandByCode');
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      select id, status from brands where lower(code) = lower(${code}) limit 1`;
    return rows[0] ?? null;
  }

  async activeRegionByName(tx: Transaction, name: string): Promise<{ id: string } | null> {
    assertTransaction(tx, 'MasterImportRepository.activeRegionByName');
    const rows = await tx.$queryRaw<{ id: string }[]>`
      select id from regions where lower(name) = lower(${name}) and status = 'active' limit 1`;
    return rows[0] ?? null;
  }

  async activeLookup(tx: Transaction, category: string, value: string): Promise<boolean> {
    assertTransaction(tx, 'MasterImportRepository.activeLookup');
    const rows = await tx.$queryRaw<unknown[]>`
      select 1 from lookups where category = ${category} and value = ${value} and is_active limit 1`;
    return rows.length > 0;
  }

  async brandCodeTaken(tx: Transaction, code: string): Promise<boolean> {
    assertTransaction(tx, 'MasterImportRepository.brandCodeTaken');
    const rows = await tx.$queryRaw<unknown[]>`
      select 1 from brands where lower(code) = lower(${code}) limit 1`;
    return rows.length > 0;
  }

  /** Is the name used by an active record of the table (inside one brand for locations), without regard to case? */
  async activeNameTaken(
    tx: Transaction,
    table: MasterTable,
    name: string,
    brandId: string | null = null,
  ): Promise<boolean> {
    assertTransaction(tx, 'MasterImportRepository.activeNameTaken');
    const inBrand = table === 'locations';
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from ${table} where lower(name) = lower($1) and status = 'active'${
        inBrand ? ' and brand_id = $2' : ''
      } limit 1`,
      ...(inBrand ? [name, brandId] : [name]),
    );
    return rows.length > 0;
  }
}
