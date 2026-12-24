import { Injectable } from '@nestjs/common';
import { ids } from '@tdms/shared';
import { IdCounterRepository } from './id-counter.repository.js';
import type { Transaction } from './transaction.js';

/**
 * Hands out the next ID of a prefix (FS-09). The format and the width come from the FS-07 ID kernel
 * (`ids.format`); the counter comes from id_counters. The year is the year of `date` (yyyy-mm-dd),
 * supplied by the caller, never the clock (DATA-MODEL §2, §8).
 */
@Injectable()
export class IdService {
  constructor(private readonly counters: IdCounterRepository) {}

  /** For example allocate('BAT', '2026-11-13', tx) gives 'BAT-2026-0001'. Needs a transaction client. */
  async allocate(prefix: string, date: string | undefined, tx: Transaction): Promise<string> {
    // Validates the prefix and the date (VALIDATION error) before a number is taken.
    ids.format(prefix, 1, date);
    const mode = ids.find(prefix)!.year;
    const year = mode === 'none' ? 0 : Number((date as string).slice(0, 4));
    const n = await this.counters.next(tx, prefix, year);
    // Throws VALIDATION when the number no longer fits the width; the caller's transaction then rolls back.
    return ids.format(prefix, n, date);
  }

  /** `count` consecutive IDs of a prefix with one counter statement (bulk writes, such as import rows). */
  async allocateMany(
    prefix: string,
    date: string | undefined,
    count: number,
    tx: Transaction,
  ): Promise<string[]> {
    ids.format(prefix, 1, date);
    if (!Number.isInteger(count) || count < 1) return [];
    const mode = ids.find(prefix)!.year;
    const year = mode === 'none' ? 0 : Number((date as string).slice(0, 4));
    const last = await this.counters.nextRange(tx, prefix, year, count);
    const out: string[] = [];
    for (let n = last - count + 1; n <= last; n++) out.push(ids.format(prefix, n, date));
    return out;
  }
}
