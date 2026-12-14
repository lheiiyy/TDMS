import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { ErrorLogEntry } from '../database/error-log.writer.js';
import type { Transaction } from '../database/transaction.js';
import { LAST_ERROR_MAX_CHARS } from './job-error.js';

/** What a caller asks to run (FS-13). A null or missing dedupeKey is never deduplicated. */
export interface EnqueueInput {
  type: string;
  dedupeKey?: string | null;
  payload?: unknown;
  /** Earliest start; default the database's now(). */
  runAfter?: Date;
}

export interface EnqueueResult {
  id: string;
  /** True when an open (Pending or Running) job with the same type and key already existed. */
  coalesced: boolean;
}

/** A job this worker holds. `rowVersion` is the fencing token taken at the claim. */
export interface ClaimedJob {
  id: string;
  type: string;
  dedupeKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
  cursor: string | null;
  rowVersion: number;
}

/** The fence of a held job: every write after the claim matches id, Running and this row_version. */
export interface JobFence {
  id: string;
  rowVersion: number;
}

/** A Running job whose lease ran out, after the reclaim moved it. */
export interface ReclaimedJob {
  id: string;
  type: string;
  status: 'Pending' | 'Failed';
  attempts: number;
}

interface ClaimRow {
  id: string;
  type: string;
  dedupe_key: string | null;
  payload: unknown;
  attempts: number;
  max_attempts: number;
  cursor: string | null;
  row_version: number;
}

type Executor = PrismaService | Transaction;

/** The error_log fields a reclaim gives each job it turns Failed; entity_ref and payload come per row. */
export interface ReclaimFailedLog {
  environment: string;
  code: string;
  errorClass: string;
}

/** The error_log insert fed by a CTE `f` that returns the Failed job; $3..$15 are the entry. */
const INSERT_ERROR_LOG_FROM_F = `insert into error_log
         (request_id, environment, method, route, http_status, code, error_class, message, stack,
          duration_ms, user_id, entity_ref, payload)
       select $3::text, $4::text, $5::text, $6::text, $7::integer, $8::text, $9::text, $10::text,
              $11::text, $12::integer, $13::text, $14::text, $15::jsonb
       from f`;

const FENCE = `id = $1::bigint and status = 'Running' and row_version = $2`;

/**
 * The only SQL on `jobs` (layers; FS-13 plan, worker design). Every method is one statement, so
 * each is its own short transaction: no lock is held between calls, and none while a handler runs.
 * After the claim, every write is fenced by id, status Running and the claimed row_version: a
 * write that matches zero rows means the lease was lost (decision A). Heartbeat and checkpoint do
 * not bump row_version; every state change (claim, complete, retry, fail, release, reclaim) does.
 * Times come from the database's now(), so the queue has one clock.
 */
@Injectable()
export class JobsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Adds a job, or returns the open job with the same (type, dedupe_key) (index
   * jobs_open_dedupe_unique, migration 0004). `tx` lets a caller enqueue inside its own business
   * transaction; without it the insert is its own statement.
   */
  async enqueue(input: EnqueueInput, tx?: Transaction): Promise<EnqueueResult> {
    const db: Executor = tx ?? this.prisma;
    const key = input.dedupeKey ?? null;
    const payload = input.payload === undefined ? null : JSON.stringify(input.payload);
    const runAfter = input.runAfter ? input.runAfter.toISOString() : null;
    // A conflicting open job can finish between the insert and the read; try again (bounded).
    for (let i = 0; i < 3; i += 1) {
      const inserted = await db.$queryRawUnsafe<{ id: string }[]>(
        `insert into jobs (type, dedupe_key, payload, run_after)
         values ($1, $2, $3::jsonb, coalesce($4::timestamptz, now()))
         on conflict (type, dedupe_key) where status in ('Pending', 'Running') and dedupe_key is not null
         do nothing
         returning id::text as id`,
        input.type,
        key,
        payload,
        runAfter,
      );
      if (inserted[0]) return { id: inserted[0].id, coalesced: false };
      const open = await db.$queryRawUnsafe<{ id: string }[]>(
        `select id::text as id from jobs
         where type = $1 and dedupe_key = $2 and status in ('Pending', 'Running')`,
        input.type,
        key,
      );
      if (open[0]) return { id: open[0].id, coalesced: true };
    }
    throw new Error('JobsRepository.enqueue: the open job kept changing; try again.');
  }

  /**
   * Takes the oldest due Pending job: one statement with FOR UPDATE SKIP LOCKED, so two claimers
   * never get the same job and neither waits on the other. The row lock ends with the statement.
   */
  async claim(): Promise<ClaimedJob | null> {
    const rows = await this.prisma.$queryRawUnsafe<ClaimRow[]>(
      `with c as (
         select id from jobs
         where status = 'Pending' and run_after <= now()
         order by run_after, id
         limit 1
         for update skip locked
       )
       update jobs j
       set status = 'Running', attempts = j.attempts + 1, updated_at = now(),
           row_version = j.row_version + 1
       from c
       where j.id = c.id
       returning j.id::text as id, j.type, j.dedupe_key, j.payload, j.attempts, j.max_attempts,
                 j.cursor, j.row_version`,
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      type: r.type,
      dedupeKey: r.dedupe_key,
      payload: r.payload,
      attempts: Number(r.attempts),
      maxAttempts: Number(r.max_attempts),
      cursor: r.cursor,
      rowVersion: Number(r.row_version),
    };
  }

  /** Renews the lease (updated_at). No row_version change. False when the lease is lost. */
  async heartbeat(f: JobFence): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `update jobs set updated_at = now() where ${FENCE}`,
      f.id,
      f.rowVersion,
    );
    return n === 1;
  }

  /** Saves the resume point and renews the lease. No row_version change. False when the lease is lost. */
  async checkpoint(f: JobFence, cursor: string | null): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `update jobs set cursor = $3, updated_at = now() where ${FENCE}`,
      f.id,
      f.rowVersion,
      cursor,
    );
    return n === 1;
  }

  /**
   * FS-17: ends a still Pending job that is no longer needed (Done, payload cleared) in the caller's
   * transaction, so a raw reset token does not stay in `jobs.payload` after its reset was used or
   * replaced. A Running job is left to its worker, which clears the payload when it finishes.
   */
  async dropPending(tx: Transaction, type: string, dedupeKey: string): Promise<number> {
    return tx.$executeRawUnsafe(
      `update jobs set status = 'Done', payload = null, last_error = null, updated_at = now(),
         row_version = row_version + 1
       where type = $1 and dedupe_key = $2 and status = 'Pending'`,
      type,
      dedupeKey,
    );
  }

  /** Running to Done. With `clearPayload` (FS-17) the payload is cleared in the same statement. */
  async complete(f: JobFence, clearPayload = false): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `update jobs set status = 'Done', last_error = null, updated_at = now(),
         row_version = row_version + 1,
         payload = case when $3::boolean then null else payload end
       where ${FENCE}`,
      f.id,
      f.rowVersion,
      clearPayload,
    );
    return n === 1;
  }

  /** Running back to Pending after a failed attempt, due after the back-off. The cursor is kept. */
  async retry(f: JobFence, delaySeconds: number, lastError: string): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `update jobs set status = 'Pending', run_after = now() + make_interval(secs => $3::integer),
         last_error = $4, updated_at = now(), row_version = row_version + 1
       where ${FENCE}`,
      f.id,
      f.rowVersion,
      delaySeconds,
      lastError.slice(0, LAST_ERROR_MAX_CHARS),
    );
    return n === 1;
  }

  /**
   * Running to Failed (the attempts are used up) and its error_log row, in ONE statement (decision B):
   * the row is written only when the fenced update matched, and a failed insert undoes the update, so
   * a job is never Failed without its row. `log` is built by buildJobErrorLogEntry (privacy rules).
   * With `clearPayload` (FS-17) the payload is cleared in the same statement.
   */
  async fail(
    f: JobFence,
    lastError: string,
    log: ErrorLogEntry,
    clearPayload = false,
  ): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `with f as (
         update jobs set status = 'Failed', last_error = $16, updated_at = now(),
           row_version = row_version + 1,
           payload = case when $17::boolean then null else payload end
         where ${FENCE}
         returning id
       )
       ${INSERT_ERROR_LOG_FROM_F}`,
      f.id,
      f.rowVersion,
      log.requestId,
      log.environment,
      log.method,
      log.route,
      log.httpStatus,
      log.code,
      log.errorClass,
      log.message,
      log.stack,
      log.durationMs,
      log.userId,
      log.entityRef,
      log.payload,
      lastError.slice(0, LAST_ERROR_MAX_CHARS),
      clearPayload,
    );
    return n === 1;
  }

  /**
   * Shutdown: hands the job back unfinished. Pending, due now, the cursor kept and the attempt given
   * back (it did not fail).
   */
  async release(f: JobFence): Promise<boolean> {
    const n = await this.prisma.$executeRawUnsafe(
      `update jobs set status = 'Pending', run_after = now(), attempts = attempts - 1,
         updated_at = now(), row_version = row_version + 1
       where ${FENCE}`,
      f.id,
      f.rowVersion,
    );
    return n === 1;
  }

  /**
   * Running jobs with no heartbeat for `leaseSeconds` are treated as crashed: back to Pending (cursor
   * kept, due now), or Failed when the attempts are used up. Each moved row gets a new row_version,
   * so the old holder's later writes match nothing. A row whose heartbeat lands first is skipped
   * (the update re-checks updated_at after any lock wait). Every job turned Failed gets its
   * error_log row in the same statement (decision B), one row each: all or nothing. The row's
   * payload is only the job type and attempts (the same keys buildJobErrorLogEntry passes through
   * redact(), none of them sensitive); the job payload is never copied. A job of a type in
   * `clearPayloadTypes` (FS-17) that turns Failed has its payload cleared in the same statement.
   */
  async reclaimStale(
    leaseSeconds: number,
    lastError: string,
    failedLog: ReclaimFailedLog,
    clearPayloadTypes: readonly string[] = [],
  ): Promise<ReclaimedJob[]> {
    const rows = await this.prisma.$queryRawUnsafe<
      { id: string; type: string; status: 'Pending' | 'Failed'; attempts: number }[]
    >(
      `with r as (
         update jobs
         set status = case when attempts >= max_attempts then 'Failed' else 'Pending' end,
             run_after = case when attempts >= max_attempts then run_after else now() end,
             last_error = $2,
             updated_at = now(),
             row_version = row_version + 1,
             payload = case when attempts >= max_attempts and type = any($6::text[]) then null
                            else payload end
         where status = 'Running' and updated_at < now() - make_interval(secs => $1::integer)
         returning id, type, status, attempts
       ),
       l as (
         insert into error_log (environment, code, error_class, entity_ref, payload)
         select $3::text, $4::text, $5::text, 'job:' || r.id::text,
                jsonb_build_object('job_type', r.type, 'attempts', r.attempts)
         from r
         where r.status = 'Failed'
       )
       select id::text as id, type, status, attempts from r order by id`,
      leaseSeconds,
      lastError.slice(0, LAST_ERROR_MAX_CHARS),
      failedLog.environment,
      failedLog.code,
      failedLog.errorClass,
      [...clearPayloadTypes],
    );
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      status: r.status,
      attempts: Number(r.attempts),
    }));
  }
}
