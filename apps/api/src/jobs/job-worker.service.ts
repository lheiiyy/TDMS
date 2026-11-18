import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { jobs } from '@tdms/shared';
import { ErrorLogWriter } from '../database/error-log.writer.js';
import { errorClassOf } from '../observability/error-log-entry.js';
import { buildJobErrorLogEntry, lastErrorOf, LEASE_EXPIRED } from './job-error.js';
import {
  JobHandlerRegistry,
  LeaseLostError,
  UnknownJobTypeError,
  type JobContext,
} from './job-handler.registry.js';
import { JOB_ENVIRONMENT, JOB_TIMINGS, type JobTimings } from './job-timings.js';
import { JobsRepository, type ClaimedJob, type JobFence } from './jobs.repository.js';

interface Held {
  job: ClaimedJob;
  fence: JobFence;
  abort: AbortController;
  lost: boolean;
}

/**
 * The job worker (FS-13, option (a): inside the API process, started only when
 * JOBS_WORKER_ENABLED=on). One job at a time per process. Each cycle: reclaim expired leases, claim
 * one due job (a single SKIP LOCKED statement), run its handler outside any transaction with a
 * heartbeat, then finish it with one fenced statement. No database lock or transaction is open
 * while the handler runs, so none is held across email or file calls.
 */
@Injectable()
export class JobWorkerService implements OnModuleDestroy {
  private readonly logger = new Logger('JobWorker');
  private started = false;
  private stopping = false;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<boolean> | null = null;
  private held: Held | null = null;
  private stopped: Promise<void> | null = null;

  constructor(
    private readonly repo: JobsRepository,
    private readonly registry: JobHandlerRegistry,
    private readonly errorLog: ErrorLogWriter,
    @Inject(JOB_TIMINGS) private readonly timings: JobTimings,
    @Inject(JOB_ENVIRONMENT) private readonly environment: string,
  ) {}

  /** Starts polling. Called from main.ts only when the worker is enabled. */
  start(): void {
    if (this.started || this.stopping) return;
    this.started = true;
    this.logger.log('Job worker started.');
    this.schedule(0);
  }

  get isRunning(): boolean {
    return this.started && !this.stopping;
  }

  /**
   * One cycle; true when a job was claimed. Public for tests and for a later separate worker entry
   * (options (b) and (c)); in the API it runs from the poll timer.
   */
  runOnce(): Promise<boolean> {
    const run = this.cycle();
    this.inFlight = run;
    const clear = (): void => {
      if (this.inFlight === run) this.inFlight = null;
    };
    run.then(clear, clear);
    return run;
  }

  /**
   * Shutdown (enableShutdownHooks): stop claiming, give the current job the grace period, then
   * release it (Pending, cursor kept, attempt given back). Runs before the database client closes.
   */
  stop(): Promise<void> {
    if (!this.stopped) this.stopped = this.shutdown();
    return this.stopped;
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private async shutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const inFlight = this.inFlight;
    if (!inFlight) return;
    let graceTimer: NodeJS.Timeout | undefined;
    const finished = await Promise.race([
      inFlight.then(
        () => true,
        () => true,
      ),
      new Promise<false>((resolve) => {
        graceTimer = setTimeout(() => resolve(false), this.timings.graceMs);
      }),
    ]);
    clearTimeout(graceTimer);
    const held = this.held;
    if (finished || !held || held.lost) return;
    held.lost = true;
    held.abort.abort();
    try {
      const released = await this.repo.release(held.fence);
      this.logger.warn(
        released
          ? `Job ${held.job.id} released at shutdown.`
          : `Job ${held.job.id} was already taken at shutdown.`,
      );
    } catch (e) {
      this.logger.error(`Job ${held.job.id} release failed: ${errorClassOf(e)}.`);
    }
  }

  private schedule(ms: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    let claimed = false;
    try {
      claimed = await this.runOnce();
    } catch (e) {
      // The database may be down; the lease reclaim recovers any job left Running.
      this.logger.error(`Job cycle failed: ${errorClassOf(e)}.`);
    }
    this.schedule(claimed ? 0 : this.timings.pollMs);
  }

  private async cycle(): Promise<boolean> {
    if (this.stopping) return false;
    await this.reclaimExpired();
    if (this.stopping) return false;
    const job = await this.repo.claim();
    if (!job) return false;
    await this.execute(job);
    return true;
  }

  /** Expired leases: back to Pending, or Failed with an error_log row (decision B). */
  private async reclaimExpired(): Promise<void> {
    const moved = await this.repo.reclaimStale(this.timings.leaseSeconds, LEASE_EXPIRED);
    for (const r of moved) {
      if (r.status !== 'Failed') {
        this.logger.warn(`Job ${r.id} lease expired; queued again.`);
        continue;
      }
      this.logger.warn(`Job ${r.id} lease expired; attempts used up, Failed.`);
      await this.errorLog.write(
        buildJobErrorLogEntry({
          id: r.id,
          type: r.type,
          attempts: r.attempts,
          errorClass: LEASE_EXPIRED,
          environment: this.environment,
        }),
      );
    }
  }

  private async execute(job: ClaimedJob): Promise<void> {
    const held: Held = {
      job,
      fence: { id: job.id, rowVersion: job.rowVersion },
      abort: new AbortController(),
      lost: false,
    };
    this.held = held;
    const markLost = (): void => {
      if (held.lost) return;
      held.lost = true;
      held.abort.abort();
      this.logger.warn(`Job ${job.id} lost its lease; stopped without writing.`);
    };
    const heartbeat = setInterval(() => {
      if (held.lost) return;
      this.repo.heartbeat(held.fence).then(
        (ok) => {
          if (!ok) markLost();
        },
        (e: unknown) => this.logger.error(`Job ${job.id} heartbeat failed: ${errorClassOf(e)}.`),
      );
    }, this.timings.heartbeatMs);

    try {
      const handler = this.registry.get(job.type);
      if (!handler) throw new UnknownJobTypeError();
      const ctx: JobContext = {
        id: job.id,
        type: job.type,
        payload: job.payload,
        attempt: job.attempts,
        cursor: job.cursor,
        signal: held.abort.signal,
        checkpoint: async (cursor) => {
          if (held.lost) throw new LeaseLostError();
          if (!(await this.repo.checkpoint(held.fence, cursor))) {
            markLost();
            throw new LeaseLostError();
          }
        },
      };
      await handler(ctx);
      if (held.lost) return;
      if (!(await this.repo.complete(held.fence))) markLost();
    } catch (e) {
      if (held.lost) return;
      await this.recordFailure(held, e);
    } finally {
      clearInterval(heartbeat);
      if (this.held === held) this.held = null;
    }
  }

  /** A failed attempt: retry after the back-off, or Failed with one error_log row. */
  private async recordFailure(held: Held, thrown: unknown): Promise<void> {
    const { job, fence } = held;
    const lastError = lastErrorOf(thrown);
    if (job.attempts < job.maxAttempts) {
      const delay = jobs.backoffSeconds(job.attempts);
      if (!(await this.repo.retry(fence, delay, lastError))) return;
      this.logger.warn(`Job ${job.id} attempt ${job.attempts} failed; retry in ${delay} s.`);
      return;
    }
    if (!(await this.repo.fail(fence, lastError))) return;
    this.logger.error(`Job ${job.id} failed after ${job.attempts} attempts.`);
    await this.errorLog.write(
      buildJobErrorLogEntry({
        id: job.id,
        type: job.type,
        attempts: job.attempts,
        thrown,
        environment: this.environment,
      }),
    );
  }
}
