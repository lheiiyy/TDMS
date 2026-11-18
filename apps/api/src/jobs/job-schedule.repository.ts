import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** A due job_schedule row, locked by the scheduler's transaction. */
export interface DueSchedule {
  id: string;
  jobType: string;
  cadence: string;
  nextRunAt: Date;
}

/**
 * The only SQL on `job_schedule` (layers; FS-13). Used inside the scheduler's one short transaction:
 * the due rows are locked FOR UPDATE SKIP LOCKED, so a second scheduler skips them, and the lock
 * ends when the transaction commits.
 */
@Injectable()
export class JobScheduleRepository {
  /** The database clock: the queue and the schedule use the same now(). */
  async databaseNow(tx: Transaction): Promise<Date> {
    assertTransaction(tx, 'JobScheduleRepository.databaseNow');
    const rows = await tx.$queryRawUnsafe<{ now: Date }[]>(`select now() as now`);
    return new Date(rows[0]!.now);
  }

  /** Active rows whose next_run_at has come, oldest first; rows another scheduler holds are skipped. */
  async lockDue(tx: Transaction): Promise<DueSchedule[]> {
    assertTransaction(tx, 'JobScheduleRepository.lockDue');
    const rows = await tx.$queryRawUnsafe<
      { id: string; job_type: string; cadence: string; next_run_at: Date }[]
    >(
      `select id::text as id, job_type, cadence, next_run_at from job_schedule
       where is_active and next_run_at <= now()
       order by next_run_at, id
       for update skip locked`,
    );
    return rows.map((r) => ({
      id: r.id,
      jobType: r.job_type,
      cadence: r.cadence,
      nextRunAt: new Date(r.next_run_at),
    }));
  }

  /** Moves a row to its next slot after a run was enqueued. */
  async advance(tx: Transaction, id: string, nextRunAt: Date): Promise<void> {
    assertTransaction(tx, 'JobScheduleRepository.advance');
    await tx.$executeRawUnsafe(
      `update job_schedule set next_run_at = $2::timestamptz, last_run_at = now(),
         updated_at = now(), row_version = row_version + 1
       where id = $1::bigint`,
      id,
      nextRunAt.toISOString(),
    );
  }
}
