import 'reflect-metadata';
import { scope } from '@tdms/shared';
import { BaseRepository, type ScopeColumns } from '../database/base.repository.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { assertFilterInScope, requireInScope } from './scope.js';

const COLUMNS: ScopeColumns = { own: 'owner_id', stores: 'location_id' };
const READ = ['id', 'name'] as const;

class Probe extends BaseRepository {
  list(tx: Transaction, s: scope.Scope, columns: ScopeColumns | undefined = COLUMNS) {
    return super.list(tx, 'probe_scope', s, READ, { scopeColumns: columns });
  }
  total(tx: Transaction, s: scope.Scope, columns: ScopeColumns | undefined = COLUMNS) {
    return this.count(tx, 'probe_scope', s, columns);
  }
  one(tx: Transaction, id: string, s: scope.Scope, columns: ScopeColumns | undefined = COLUMNS) {
    return this.findInScope(tx, 'probe_scope', id, s, READ, columns);
  }
}

// FS-18 request item 4: a record outside the scope is NOT_FOUND, a filter outside it is NOT_IN_SCOPE, and the
// list, the count and the single read share one predicate.
describe('scope engine (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new Probe();
  const mine = scope.scopeFor('own', { userId: 'USR-0001' });
  const stores = scope.scopeFor('stores', {
    userId: 'USR-0001',
    locationIds: ['LOC-0001', 'LOC-0002'],
  });

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await db.prisma.$executeRawUnsafe(
      `create table probe_scope (id text primary key, name text not null, owner_id text not null, location_id text not null)`,
    );
    await db.prisma.$executeRawUnsafe(`insert into probe_scope values
      ('A','a','USR-0001','LOC-0001'), ('B','b','USR-0002','LOC-0001'),
      ('C','c','USR-0001','LOC-0003'), ('D','d','USR-0002','LOC-0002')`);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('all behaves as before: every row, no columns needed', async () => {
    expect((await uow.run((tx) => repo.list(tx, scope.SCOPE_ALL, {}))).map((r) => r.id)).toEqual([
      'A',
      'B',
      'C',
      'D',
    ]);
    expect(await uow.run((tx) => repo.total(tx, scope.SCOPE_ALL, {}))).toBe(4);
  });

  it('own: list, count and single read use the same predicate', async () => {
    expect((await uow.run((tx) => repo.list(tx, mine))).map((r) => r.id)).toEqual(['A', 'C']);
    expect(await uow.run((tx) => repo.total(tx, mine))).toBe(2);
    expect(await uow.run((tx) => repo.one(tx, 'A', mine))).toEqual({ id: 'A', name: 'a' });
    expect(await uow.run((tx) => repo.one(tx, 'B', mine))).toBeNull();
  });

  it('stores: list, count and single read use the same predicate', async () => {
    expect((await uow.run((tx) => repo.list(tx, stores))).map((r) => r.id)).toEqual([
      'A',
      'B',
      'D',
    ]);
    expect(await uow.run((tx) => repo.total(tx, stores))).toBe(3);
    expect(await uow.run((tx) => repo.one(tx, 'C', stores))).toBeNull();
    const none = scope.scopeFor('stores', { userId: 'USR-0001', locationIds: [] });
    expect(await uow.run((tx) => repo.list(tx, none))).toEqual([]);
  });

  it('a record outside the scope and an unknown id both answer NOT_FOUND', () => {
    const outside = uow.run((tx) => repo.one(tx, 'B', mine)).then(requireInScope);
    const unknown = uow.run((tx) => repo.one(tx, 'ZZ', mine)).then(requireInScope);
    return Promise.all([
      expect(outside).rejects.toMatchObject({ code: 'NOT_FOUND' }),
      expect(unknown).rejects.toMatchObject({ code: 'NOT_FOUND' }),
    ]);
  });

  it('an in-scope record is returned', async () => {
    const row = requireInScope(await uow.run((tx) => repo.one(tx, 'A', mine)));
    expect(row).toEqual({ id: 'A', name: 'a' });
  });

  it('a filter naming another user or a store outside the scope answers NOT_IN_SCOPE', () => {
    expect(() => assertFilterInScope(mine, { userId: 'USR-0002' })).toThrow(
      expect.objectContaining({ code: 'NOT_IN_SCOPE' }),
    );
    expect(() => assertFilterInScope(stores, { locationIds: ['LOC-0001', 'LOC-0003'] })).toThrow(
      expect.objectContaining({ code: 'NOT_IN_SCOPE' }),
    );
    expect(() => assertFilterInScope(mine, { userId: 'USR-0001' })).not.toThrow();
    expect(() => assertFilterInScope(stores, { locationIds: ['LOC-0002'] })).not.toThrow();
    expect(() => assertFilterInScope(scope.SCOPE_ALL, { userId: 'USR-0009' })).not.toThrow();
  });

  it('a table without the needed column refuses the scope instead of widening it', async () => {
    await expect(uow.run((tx) => repo.list(tx, mine, {}))).rejects.toThrow(/owner column/);
    await expect(uow.run((tx) => repo.total(tx, stores, { own: 'owner_id' }))).rejects.toThrow(
      /store column/,
    );
    await expect(uow.run((tx) => repo.one(tx, 'A', mine, {}))).rejects.toThrow(/owner column/);
  });

  it('a column name is checked and quoted, never taken as SQL', async () => {
    await expect(
      uow.run((tx) => repo.list(tx, mine, { own: 'owner_id; drop table probe_scope' })),
    ).rejects.toThrow(/Invalid/);
  });
});
