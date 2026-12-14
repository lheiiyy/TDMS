import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { jobs } from '@tdms/shared';
import { errorClassOf } from '../observability/error-log-entry.js';
import { buildJobErrorLogEntry, JOB_FAILED, lastErrorOf, LEASE_EXPIRED } from './job-error.js';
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
    if (this.stopping) {
      // stop() began while the claim was in flight: hand the job back, do not start it.
      await this.repo.release({ id: job.id, rowVersion: job.rowVersion });
      this.logger.warn(`Job ${job.id} released: shutdown began during the claim.`);
      return false;
    }
    await this.execute(job);
    return true;
  }

  /**
   * Expired leases: back to Pending, or Failed. The repository writes each Failed job's error_log
   * row in the same statement (decision B).
   */
  private async reclaimExpired(): Promise<void> {
    const moved = await this.repo.reclaimStale(
      this.timings.leaseSeconds,
      LEASE_EXPIRED,
      {
        environment: this.environment,
        code: JOB_FAILED,
        errorClass: LEASE_EXPIRED,
      },
      this.registry.payloadClearingTypes(),
    );
    for (const r of moved) {
      this.logger.warn(
        r.status === 'Failed'
          ? `Job ${r.id} lease expired; attempts used up, Failed.`
          : `Job ${r.id} lease expired; queued again.`,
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
      let completed: boolean;
      try {
        completed = await this.repo.complete(held.fence, this.registry.clearsPayload(job.type));
      } catch (e) {
        // The handler succeeded; this is not a failed attempt. Stop the heartbeat (finally) and
        // leave the job Running: the lease reclaim requeues it.
        this.logger.error(
          `Job ${job.id} finished but could not be marked Done: ${errorClassOf(e)}; ` +
            'the lease reclaim will queue it again.',
        );
        return;
      }
      if (!completed) markLost();
    } catch (e) {
      if (held.lost) return;
      await this.recordFailure(held, e);
    } finally {
      clearInterval(heartbeat);
      if (this.held === held) this.held = null;
    }
  }

  /** A failed attempt: retry after the back-off, or Failed with its error_log row (one statement). */
  private async recordFailure(held: Held, thrown: unknown): Promise<void> {
    const { job, fence } = held;
    const lastError = lastErrorOf(thrown);
    if (job.attempts < job.maxAttempts) {
      const delay = jobs.backoffSeconds(job.attempts);
      if (!(await this.repo.retry(fence, delay, lastError))) return;
      this.logger.warn(`Job ${job.id} attempt ${job.attempts} failed; retry in ${delay} s.`);
      return;
    }
    const log = buildJobErrorLogEntry({
      id: job.id,
      type: job.type,
      attempts: job.attempts,
      thrown,
      environment: this.environment,
    });
    if (!(await this.repo.fail(fence, lastError, log, this.registry.clearsPayload(job.type))))
      return;
    this.logger.error(`Job ${job.id} failed after ${job.attempts} attempts.`);
  }
}
