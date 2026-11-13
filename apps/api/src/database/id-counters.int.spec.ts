import 'reflect-metadata';
import { ids } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { IdCounterRepository } from './id-counter.repository.js';
import { IdService } from './id.service.js';

// FS-09 PR 1 against the real migrations: id_counters and the allocator (acceptance items 1 and 3).
describe('id_counters and IdService (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const svc = new IdService(new IdCounterRepository());
  const q = <T>(sql: string) => db.prisma.$queryRawUnsafe<T[]>(sql);
  const alloc = (prefix: string, date?: string) =>
    db.prisma.$transaction((tx) => svc.allocate(prefix, date, tx));

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('allocates consecutive numbers per prefix and year', async () => {
    expect(await alloc('PER')).toBe('PER-000001');
    expect(await alloc('PER')).toBe('PER-000002');
    expect(await alloc('BAT', '2026-11-13')).toBe('BAT-2026-0001');
    expect(await alloc('BAT', '2027-01-02')).toBe('BAT-2027-0001');
    expect(await alloc('BAT', '2026-12-31')).toBe('BAT-2026-0002');
    expect(await alloc('TEMP', '2026-05-05')).toBe('TEMP-26-0001');
    const rows = await q<{ prefix: string; year: number; last_value: number }>(
      `select prefix, year, last_value from id_counters where prefix in ('PER','BAT','TEMP') order by prefix, year`,
    );
    expect(rows).toEqual([
      { prefix: 'BAT', year: 2026, last_value: 2 },
      { prefix: 'BAT', year: 2027, last_value: 1 },
      { prefix: 'PER', year: 0, last_value: 2 },
      { prefix: 'TEMP', year: 2026, last_value: 1 },
    ]);
  });

  it('50 parallel allocations on the same prefix and year are distinct and consecutive', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, () => alloc('EMP')));
    expect(new Set(results).size).toBe(50);
    const numbers = results.map((id) => ids.parse(id).number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    results.forEach((id) => expect(id).toMatch(/^EMP-\d{6}$/));
  });

  it('50 parallel allocations with a year keep one sequence per year', async () => {
    const dates = Array.from({ length: 50 }, (_, i) => (i % 2 === 0 ? '2026-01-01' : '2027-01-01'));
    const results = await Promise.all(dates.map((d) => alloc('SES', d)));
    expect(new Set(results).size).toBe(50);
    const y26 = results.filter((r) => r.startsWith('SES-2026-')).map((r) => ids.parse(r).number);
    expect(y26.sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
  });

  it('a rolled-back transaction takes its number back with it (a repeat is only possible when nothing was committed)', async () => {
    await expect(
      db.prisma.$transaction(async (tx) => {
        await svc.allocate('LOC', undefined, tx);
        throw new Error('forced');
      }),
    ).rejects.toThrow('forced');
    expect(await alloc('LOC')).toBe('LOC-0001');
  });

  it('refuses the root client (a number must belong to a business transaction)', async () => {
    await expect(new IdCounterRepository().next(db.prisma as never, 'PER', 0)).rejects.toThrow(
      /transaction client/,
    );
  });

  it('the database rejects a decrease, a key change, a delete and a truncate', async () => {
    await alloc('USR');
    await expect(
      q(`update id_counters set last_value = last_value - 1 where prefix = 'PER'`),
    ).rejects.toThrow(/cannot go down/);
    await expect(q(`update id_counters set year = 5 where prefix = 'USR'`)).rejects.toThrow(
      /cannot change/,
    );
    await expect(q(`delete from id_counters where prefix = 'PER'`)).rejects.toThrow(/not allowed/);
    await expect(q('truncate id_counters')).rejects.toThrow(/not allowed/);
    // raising the number is allowed (the allocator does it)
    await q(`update id_counters set last_value = last_value + 1 where prefix = 'USR'`);
  });

  it('rejects a prefix outside the FS-07 registry, a wrong year and a zero counter', async () => {
    await expect(q(`insert into id_counters values ('ZZZ', 0, 1)`)).rejects.toThrow(
      /prefix_year_rule/,
    );
    await expect(q(`insert into id_counters values ('PER', 2026, 1)`)).rejects.toThrow(
      /prefix_year_rule/,
    );
    await expect(q(`insert into id_counters values ('BAT', 0, 1)`)).rejects.toThrow(
      /prefix_year_rule/,
    );
    await expect(q(`insert into id_counters values ('HOL', 0, 0)`)).rejects.toThrow(
      /last_value_positive/,
    );
  });

  it('every registry prefix is accepted with the year its mode needs', async () => {
    for (const f of ids.registry) {
      await q(
        `insert into id_counters (prefix, year, last_value) values ('${f.prefix}', ${f.year === 'none' ? 0 : 2026}, 1) on conflict do nothing`,
      );
    }
    const n = await q<{ n: number }>(`select count(*)::int as n from id_counters`);
    expect(n[0]!.n).toBeGreaterThanOrEqual(ids.registry.length);
  });
});
