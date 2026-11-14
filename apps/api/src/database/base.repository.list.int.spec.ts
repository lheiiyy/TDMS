import 'reflect-metadata';
import { scope } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { BaseRepository } from './base.repository.js';
import { UnitOfWork } from './unit-of-work.js';
import type { Transaction } from './transaction.js';

class ListProbe extends BaseRepository {
  read(tx: Transaction, s: scope.Scope, options?: { limit?: number; offset?: number }) {
    return this.list(tx, 'probe_list', s, ['id', 'name'], options);
  }
  // A list call without a scope must not compile (FS-09 acceptance 4).
  readNoScope(tx: Transaction) {
    // @ts-expect-error scope is a required argument
    return this.list(tx, 'probe_list', ['id']);
  }
  readBadScope(tx: Transaction, s: unknown) {
    return this.list(tx, 'probe_list', s as scope.Scope, ['id']);
  }
}

describe('BaseRepository.list (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new ListProbe();

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await db.prisma.$executeRawUnsafe(
      `create table probe_list (id text primary key, name text not null, secret text not null default 'x')`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into probe_list (id, name) values ('A','a'),('B','b'),('C','c')`,
    );
  });

  afterAll(async () => {
    await db.drop();
  });

  it('lists with the explicit all scope, readable columns only, in id order', async () => {
    const rows = await uow.run((tx) => repo.read(tx, scope.SCOPE_ALL));
    expect(rows).toEqual([
      { id: 'A', name: 'a' },
      { id: 'B', name: 'b' },
      { id: 'C', name: 'c' },
    ]);
  });

  it('pages with limit and offset and refuses bad values', async () => {
    const rows = await uow.run((tx) => repo.read(tx, scope.SCOPE_ALL, { limit: 1, offset: 1 }));
    expect(rows).toEqual([{ id: 'B', name: 'b' }]);
    await expect(uow.run((tx) => repo.read(tx, scope.SCOPE_ALL, { limit: 0 }))).rejects.toThrow();
    await expect(uow.run((tx) => repo.read(tx, scope.SCOPE_ALL, { limit: 201 }))).rejects.toThrow();
  });

  it('refuses a missing or unknown scope at runtime, before any query', async () => {
    await expect(uow.run((tx) => repo.readNoScope(tx))).rejects.toThrow(/scope/i);
    for (const bad of [undefined, null, {}, { kind: 'own' }])
      await expect(uow.run((tx) => repo.readBadScope(tx, bad))).rejects.toThrow(/scope/i);
  });
});
