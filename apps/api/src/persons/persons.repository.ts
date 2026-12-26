import { Injectable } from '@nestjs/common';
import { personRules, scope as scopes } from '@tdms/shared';
import { BaseRepository } from '../database/base.repository.js';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** The person as the API returns it (API-CONTRACT section 1.5: listed fields only, no star). */
export interface PersonRow {
  id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  suffix: string | null;
  mobile: string;
  birth_date: string | null;
  legacy_ref: string | null;
  is_active: boolean;
  merged_into_id: string | null;
  row_version: number;
  created_at: string;
  updated_at: string;
}

export interface AliasRow {
  id: string;
  person_id: string;
  alias_type: personRules.AliasType;
  value: string;
  valid_from: string;
  valid_to: string | null;
  created_at: string;
}

const PERSON_COLUMNS = [
  'id',
  'first_name',
  'middle_name',
  'last_name',
  'suffix',
  'mobile',
  'birth_date',
  'legacy_ref',
  'is_active',
  'merged_into_id',
  'row_version',
  'created_at',
  'updated_at',
] as const;
const ALIAS_COLUMNS = 'id, person_id, alias_type, value, valid_from, valid_to, created_at';
const SELECT = PERSON_COLUMNS.join(', ');

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const day = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : String(v);

function toPerson(r: Record<string, unknown>): PersonRow {
  return {
    id: r.id as string,
    first_name: r.first_name as string,
    middle_name: (r.middle_name as string | null) ?? null,
    last_name: r.last_name as string,
    suffix: (r.suffix as string | null) ?? null,
    mobile: r.mobile as string,
    birth_date: day(r.birth_date),
    legacy_ref: (r.legacy_ref as string | null) ?? null,
    is_active: r.is_active as boolean,
    merged_into_id: (r.merged_into_id as string | null) ?? null,
    row_version: r.row_version as number,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

function toAlias(r: Record<string, unknown>): AliasRow {
  return {
    id: r.id as string,
    person_id: r.person_id as string,
    alias_type: r.alias_type as personRules.AliasType,
    value: r.value as string,
    valid_from: day(r.valid_from)!,
    valid_to: day(r.valid_to),
    created_at: iso(r.created_at),
  };
}

/** Persons are organisation-wide: no owner and no store column, so only the `all` scope applies. */
function assertAllScope(scope: scopes.Scope): void {
  scopes.assertScope(scope);
  if (scope.kind !== 'all')
    throw new Error('persons has no owner or store column; only the all scope can be applied.');
}

/** The only place with SQL on `persons` and `person_aliases` (layers). Built on the FS-09 base repository. */
@Injectable()
export class PersonsRepository extends BaseRepository {
  /** One page in id order (cursor mode): active persons only unless `includeInactive`. */
  async listPage(
    tx: Transaction,
    scope: scopes.Scope,
    options: { includeInactive: boolean; after: string | null; limit: number },
  ): Promise<PersonRow[]> {
    assertAllScope(scope);
    assertTransaction(tx, 'PersonsRepository.listPage');
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 201)
      throw new Error('listPage needs a limit of 1 to 201.');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${SELECT} from persons
       where ($1::boolean or is_active) and ($2::text is null or id > $2)
       order by id limit $3`,
      options.includeInactive,
      options.after,
      options.limit,
    );
    return rows.map(toPerson);
  }

  async findById(tx: Transaction, scope: scopes.Scope, id: string): Promise<PersonRow | null> {
    assertAllScope(scope);
    const found = await this.findInScope(tx, 'persons', id, scope, PERSON_COLUMNS);
    return found ? toPerson(found) : null;
  }

  /** Reads one person and locks it until the transaction ends. */
  async getForUpdate(tx: Transaction, id: string): Promise<PersonRow | null> {
    assertTransaction(tx, 'PersonsRepository.getForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${SELECT} from persons where id = $1 for update`,
      id,
    );
    return rows[0] ? toPerson(rows[0]) : null;
  }

  /**
   * Persons that share the normalised first name, last name and mobile of the key (D006). Merged-away persons
   * are left out. The birth date is judged by the pure rule in the service, not here.
   */
  async candidatesFor(
    tx: Transaction,
    key: { first_name: string; last_name: string; mobile: string },
  ): Promise<PersonRow[]> {
    assertTransaction(tx, 'PersonsRepository.candidatesFor');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${SELECT} from persons
       where mobile = $1
         and lower(last_name) = $2
         and lower(first_name) = $3
         and merged_into_id is null
       order by id`,
      key.mobile,
      personRules.normaliseName(key.last_name),
      personRules.normaliseName(key.first_name),
    );
    return rows.map(toPerson);
  }

  /** Serialises creates of the same normalised name and mobile, so the duplicate check cannot race (D006). */
  async lockPersonKey(
    tx: Transaction,
    key: { first_name: string; last_name: string; mobile: string },
  ): Promise<void> {
    assertTransaction(tx, 'PersonsRepository.lockPersonKey');
    await tx.$executeRawUnsafe(
      `select pg_advisory_xact_lock(hashtext($1))`,
      `person:${personRules.normaliseName(key.last_name)}|${personRules.normaliseName(key.first_name)}|${key.mobile}`,
    );
  }

  /** Locks two persons in id order (no deadlock between two merges that name the same pair the other way round). */
  async getPairForUpdate(
    tx: Transaction,
    a: string,
    b: string,
  ): Promise<{ first: PersonRow | null; second: PersonRow | null }> {
    assertTransaction(tx, 'PersonsRepository.getPairForUpdate');
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    const rowLo = await this.getForUpdate(tx, lo);
    const rowHi = lo === hi ? rowLo : await this.getForUpdate(tx, hi);
    return a <= b ? { first: rowLo, second: rowHi } : { first: rowHi, second: rowLo };
  }

  async insert(
    tx: Transaction,
    row: personRules.PersonFields & { id: string },
    userId: string | null,
  ): Promise<PersonRow> {
    assertTransaction(tx, 'PersonsRepository.insert');
    await tx.$executeRawUnsafe(
      `insert into persons (id, first_name, middle_name, last_name, suffix, mobile, birth_date, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7::date, $8, $8)`,
      row.id,
      row.first_name,
      row.middle_name,
      row.last_name,
      row.suffix,
      row.mobile,
      row.birth_date,
      userId,
    );
    return (await this.getForUpdate(tx, row.id))!;
  }

  /** Optimistic update through `updateVersioned`: row_version +1, CONFLICT with the current row when stale. */
  async update(
    tx: Transaction,
    id: string,
    expectedVersion: number,
    changes: Record<string, unknown>,
    userId: string | null,
  ): Promise<PersonRow> {
    const written = { ...changes };
    if ('birth_date' in written && written.birth_date !== null)
      written.birth_date = new Date(`${written.birth_date as string}T00:00:00Z`);
    await this.updateVersioned(
      tx,
      'persons',
      id,
      expectedVersion,
      { ...written, updated_by: userId },
      PERSON_COLUMNS,
      { stampUpdatedAt: true },
    );
    return (await this.getForUpdate(tx, id))!;
  }

  async aliasesOf(tx: Transaction, personId: string): Promise<AliasRow[]> {
    assertTransaction(tx, 'PersonsRepository.aliasesOf');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${ALIAS_COLUMNS} from person_aliases where person_id = $1 order by id`,
      personId,
    );
    return rows.map(toAlias);
  }

  /** Every alias of the same type and value, for the overlap rule. Serialised by an advisory lock on the pair. */
  async aliasesWithValue(
    tx: Transaction,
    type: personRules.AliasType,
    value: string,
  ): Promise<AliasRow[]> {
    assertTransaction(tx, 'PersonsRepository.aliasesWithValue');
    await tx.$executeRawUnsafe(
      `select pg_advisory_xact_lock(hashtext($1))`,
      `alias:${type}:${value}`,
    );
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${ALIAS_COLUMNS} from person_aliases where alias_type = $1 and value = $2`,
      type,
      value,
    );
    return rows.map(toAlias);
  }

  async insertAlias(
    tx: Transaction,
    row: { id: string; person_id: string } & personRules.AliasCreateInput,
    userId: string | null,
  ): Promise<AliasRow> {
    assertTransaction(tx, 'PersonsRepository.insertAlias');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `insert into person_aliases (id, person_id, alias_type, value, valid_from, valid_to, created_by)
       values ($1, $2, $3, $4, $5::date, $6::date, $7) returning ${ALIAS_COLUMNS}`,
      row.id,
      row.person_id,
      row.alias_type,
      row.value,
      row.valid_from,
      row.valid_to,
      userId,
    );
    return toAlias(rows[0]!);
  }

  /** One alias of the person, locked, or null. */
  async aliasForUpdate(
    tx: Transaction,
    personId: string,
    aliasId: string,
  ): Promise<AliasRow | null> {
    assertTransaction(tx, 'PersonsRepository.aliasForUpdate');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `select ${ALIAS_COLUMNS} from person_aliases where id = $1 and person_id = $2 for update`,
      aliasId,
      personId,
    );
    return rows[0] ? toAlias(rows[0]) : null;
  }

  async endDateAlias(tx: Transaction, aliasId: string, validTo: string): Promise<AliasRow> {
    assertTransaction(tx, 'PersonsRepository.endDateAlias');
    const rows = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
      `update person_aliases set valid_to = $2::date where id = $1 returning ${ALIAS_COLUMNS}`,
      aliasId,
      validTo,
    );
    return toAlias(rows[0]!);
  }
}
