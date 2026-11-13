import type { IdCounterRepository } from './id-counter.repository.js';
import { IdService } from './id.service.js';
import type { Transaction } from './transaction.js';

/** A stand-in for the counter repository: counts per (prefix, year), no database. */
function fakeCounters(): { repo: IdCounterRepository; calls: [string, number][] } {
  const calls: [string, number][] = [];
  const last = new Map<string, number>();
  const repo = {
    next: (_tx: Transaction, prefix: string, year: number) => {
      calls.push([prefix, year]);
      const n = (last.get(`${prefix}:${year}`) ?? 0) + 1;
      last.set(`${prefix}:${year}`, n);
      return Promise.resolve(n);
    },
  } as unknown as IdCounterRepository;
  return { repo, calls };
}
const tx = {} as Transaction;

describe('IdService (unit)', () => {
  it('formats with the FS-07 kernel: prefix only, full year and short year', async () => {
    const { repo, calls } = fakeCounters();
    const svc = new IdService(repo);
    expect(await svc.allocate('PER', undefined, tx)).toBe('PER-000001');
    expect(await svc.allocate('PER', '2030-01-01', tx)).toBe('PER-000002');
    expect(await svc.allocate('BAT', '2026-11-13', tx)).toBe('BAT-2026-0001');
    expect(await svc.allocate('BAT', '2027-01-02', tx)).toBe('BAT-2027-0001');
    expect(await svc.allocate('TEMP', '2026-11-13', tx)).toBe('TEMP-26-0001');
    // year 0 for a prefix without a year part; the year of the date otherwise (never the clock)
    expect(calls).toEqual([
      ['PER', 0],
      ['PER', 0],
      ['BAT', 2026],
      ['BAT', 2027],
      ['TEMP', 2026],
    ]);
  });

  it('refuses an unknown prefix or a bad date before a number is taken', async () => {
    const { repo, calls } = fakeCounters();
    const svc = new IdService(repo);
    await expect(svc.allocate('ZZZ', undefined, tx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.allocate('BAT', undefined, tx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.allocate('BAT', '2026-13-40', tx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(calls).toEqual([]);
  });
});
