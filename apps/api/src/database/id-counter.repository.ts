import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from './transaction.js';

/**
 * The only code that touches id_counters (DATA-MODEL ENT-002, migration 0005). Allocation is one
 * atomic statement: the upsert locks the (prefix, year) row until the caller's transaction ends, so
 * two parallel allocations never get the same number. The database also rejects a decrease, a
 * DELETE and a TRUNCATE, so there is no method for them here.
 */
@Injectable()
export class IdCounterRepository {
  /**
   * Takes the next number for a prefix and year (year 0 = the prefix has no year). It runs inside
   * the caller's transaction: if that rolls back, the counter row rolls back with it.
   */
  async next(tx: Transaction, prefix: string, year: number): Promise<number> {
    assertTransaction(tx, 'IdCounterRepository.next');
    const rows = await tx.$queryRaw<{ last_value: number }[]>`
      insert into id_counters (prefix, year, last_value)
      values (${prefix}, ${year}::smallint, 1)
      on conflict (prefix, year) do update
        set last_value = id_counters.last_value + 1, updated_at = now()
      returning last_value`;
    return rows[0]!.last_value;
  }

  /** Takes `count` numbers in one statement and returns the last one (the numbers are last-count+1 .. last). */
  async nextRange(tx: Transaction, prefix: string, year: number, count: number): Promise<number> {
    assertTransaction(tx, 'IdCounterRepository.nextRange');
    const rows = await tx.$queryRaw<{ last_value: number }[]>`
      insert into id_counters (prefix, year, last_value)
      values (${prefix}, ${year}::smallint, ${count}::int)
      on conflict (prefix, year) do update
        set last_value = id_counters.last_value + ${count}::int, updated_at = now()
      returning last_value`;
    return rows[0]!.last_value;
  }
}
