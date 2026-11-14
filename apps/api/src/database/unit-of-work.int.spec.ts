import 'reflect-metadata';
import { errors } from '@tdms/shared';
import { defer, lastValueFrom } from 'rxjs';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuditWriter } from './audit.writer.js';
import { BaseRepository } from './base.repository.js';
import type { Transaction } from './transaction.js';
import { UnitOfWork, UnitOfWorkInterceptor } from './unit-of-work.js';

class ProbeRepository extends BaseRepository {
  edit(
    tx: Transaction,
    id: string,
    version: number,
    changes: Record<string, unknown>,
    readable: readonly string[] = ['id', 'name', 'row_version'],
  ) {
    return this.updateVersioned(tx, 'probe_doc', id, version, changes, readable);
  }
}

// FS-09 PR 2 against the real migrations: one transaction per request, and the row_version conflict.
describe('UnitOfWork and BaseRepository.updateVersioned (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const audit = new AuditWriter();
  const repo = new ProbeRepository();
  const count = async (table: string): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`)
    )[0]!.n;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await db.prisma.$executeRawUnsafe(
      `create table probe_doc (id text primary key, name text not null, row_version integer not null default 1, hidden_note text not null default 'private')`,
    );
    await db.prisma.$executeRawUnsafe(`insert into probe_doc (id, name) values ('D1', 'first')`);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('a forced failure after a business write and its audit row rolls both back', async () => {
    const auditBefore = await count('audit_log');
    await expect(
      uow.run(async (tx) => {
        await repo.edit(tx, 'D1', 1, { name: 'changed' });
        await audit.write(tx, { id: 'AUD-000001', action: 'PROBE.EDITED', entity: 'probe_doc' });
        throw new Error('forced failure');
      }),
    ).rejects.toThrow('forced failure');
    const rows = await db.prisma.$queryRawUnsafe<{ name: string; row_version: number }[]>(
      `select name, row_version from probe_doc where id = 'D1'`,
    );
    expect(rows[0]).toEqual({ name: 'first', row_version: 1 });
    expect(await count('audit_log')).toBe(auditBefore);
  });

  it('the interceptor runs the handler in one transaction and rolls back when it fails', async () => {
    const interceptor = new UnitOfWorkInterceptor(uow);
    // A handler that writes through UnitOfWork.current(), then succeeds or fails.
    const run = (fail: boolean) =>
      lastValueFrom(
        interceptor.intercept({} as never, {
          handle: () =>
            defer(async () => {
              const r = await repo.edit(UnitOfWork.current(), 'D1', 1, { name: 'via interceptor' });
              if (fail) throw new Error('handler failed');
              return r;
            }),
        }),
      );
    await expect(run(true)).rejects.toThrow('handler failed');
    expect(
      (
        await db.prisma.$queryRawUnsafe<{ name: string }[]>(
          `select name from probe_doc where id = 'D1'`,
        )
      )[0]!.name,
    ).toBe('first');
    const ok = (await run(false)) as { name: string };
    expect(ok.name).toBe('via interceptor');
    await db.prisma.$executeRawUnsafe(
      `update probe_doc set name = 'first', row_version = 1 where id = 'D1'`,
    );
  });

  it('UnitOfWork.current() throws outside a unit of work', () => {
    expect(() => UnitOfWork.current()).toThrow(/No open unit of work/);
  });

  it('a fresh write bumps row_version by exactly 1', async () => {
    const row = await uow.run((tx) => repo.edit(tx, 'D1', 1, { name: 'second' }));
    expect(row).toMatchObject({ id: 'D1', name: 'second', row_version: 2 });
    const next = await uow.run((tx) => repo.edit(tx, 'D1', 2, { name: 'third' }));
    expect(next).toMatchObject({ name: 'third', row_version: 3 });
  });

  it('a stale write changes nothing and gives CONFLICT with the current record', async () => {
    const err = await uow.run((tx) => repo.edit(tx, 'D1', 1, { name: 'stale' })).catch((e) => e);
    expect(err).toBeInstanceOf(errors.AppError);
    expect(err.code).toBe('CONFLICT');
    expect(err.details.current).toMatchObject({ id: 'D1', name: 'third', row_version: 3 });
    const rows = await db.prisma.$queryRawUnsafe<{ name: string; row_version: number }[]>(
      `select name, row_version from probe_doc where id = 'D1'`,
    );
    expect(rows[0]).toEqual({ name: 'third', row_version: 3 });
  });

  it('a column outside readableColumns is absent from the 409 current and from the returned row', async () => {
    const cols = ['id', 'name', 'row_version'];
    const cur = (
      await db.prisma.$queryRawUnsafe<{ row_version: number }[]>(
        `select row_version from probe_doc where id = 'D1'`,
      )
    )[0]!.row_version;
    const err = await uow
      .run((tx) => repo.edit(tx, 'D1', cur - 1, { name: 'stale' }, cols))
      .catch((e) => e);
    expect(err.code).toBe('CONFLICT');
    expect(err.details.current).not.toHaveProperty('hidden_note');
    expect(Object.keys(err.details.current).sort()).toEqual(['id', 'name', 'row_version']);
    const ok = await uow.run((tx) => repo.edit(tx, 'D1', cur, { name: 'visible' }, cols));
    expect(ok).not.toHaveProperty('hidden_note');
    expect(Object.keys(ok).sort()).toEqual(['id', 'name', 'row_version']);
    await expect(uow.run((tx) => repo.edit(tx, 'D1', cur + 1, { name: 'x' }, []))).rejects.toThrow(
      /readable columns/,
    );
    await expect(
      uow.run((tx) => repo.edit(tx, 'D1', cur + 1, { name: 'x' }, ['*'])),
    ).rejects.toThrow(/Invalid readable column name/);
    await db.prisma.$executeRawUnsafe(
      `update probe_doc set name = 'third', row_version = 3 where id = 'D1'`,
    );
  });

  it('two writers with the same version: exactly one wins, the other gets CONFLICT', async () => {
    const results = await Promise.allSettled([
      uow.run((tx) => repo.edit(tx, 'D1', 3, { name: 'writer A' })),
      uow.run((tx) => repo.edit(tx, 'D1', 3, { name: 'writer B' })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason.code).toBe('CONFLICT');
  });

  it('an unknown record is NOT_FOUND, and bad input is refused before any query', async () => {
    await expect(uow.run((tx) => repo.edit(tx, 'NOPE', 1, { name: 'x' }))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(uow.run((tx) => repo.edit(tx, 'D1', 0, { name: 'x' }))).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      uow.run((tx) => repo.edit(tx, 'D1', 4, { 'name"; drop table probe_doc; --': 'x' })),
    ).rejects.toThrow(/Invalid column name/);
    await expect(uow.run((tx) => repo.edit(tx, 'D1', 4, { row_version: 99 }))).rejects.toThrow(
      /cannot be changed/,
    );
  });

  it('refuses the root client (a write outside the unit of work)', async () => {
    await expect(repo.edit(db.prisma as never, 'D1', 4, { name: 'x' })).rejects.toThrow(
      /needs the transaction client/,
    );
  });
});
