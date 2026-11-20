import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { jobs } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { errorClassOf } from '../observability/error-log-entry.js';
import { JobScheduleRepository } from './job-schedule.repository.js';
import { JOB_TIMINGS, type JobTimings } from './job-timings.js';
import { JobsRepository } from './jobs.repository.js';

/**
 * The scheduler (FS-13): job_schedule to jobs. Each tick is one short transaction: lock the due rows
 * (SKIP LOCKED), enqueue one job per row with the dedupe key `schedule:<slot>`, and move the row to
 * its next slot after now. Two instances never enqueue the same slot twice: a locked row is
 * skipped, and the dedupe key makes a repeat insert a no-op. Missed slots give one job, not one per
 * slot. An unknown cadence (decision 2) is skipped and logged, never guessed.
 */
@Injectable()
export class JobSchedulerService implements OnModuleDestroy {
  private readonly logger = new Logger('JobScheduler');
  private started = false;
  private stopping = false;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<number> | null = null;
  private readonly warned = new Set<string>();

  constructor(
    private readonly uow: UnitOfWork,
    private readonly schedules: JobScheduleRepository,
    private readonly queue: JobsRepository,
    @Inject(JOB_TIMINGS) private readonly timings: JobTimings,
  ) {}

  start(): void {
    if (this.started || this.stopping) return;
    this.started = true;
    this.logger.log('Job scheduler started.');
    this.schedule(0);
  }

  get isRunning(): boolean {
    return this.started && !this.stopping;
  }

  /** One pass; returns how many jobs it enqueued. Public for tests. */
  tick(): Promise<number> {
    const run = this.uow.run(async (tx) => {
      const now = await this.schedules.databaseNow(tx);
      let enqueued = 0;
      for (const due of await this.schedules.lockDue(tx)) {
        let next: Date;
        try {
          next = jobs.nextRunAt(due.cadence, now);
        } catch (e) {
          if (!(e instanceof jobs.CadenceError)) throw e;
          if (!this.warned.has(due.id)) {
            this.warned.add(due.id);
            this.logger.warn(`Schedule ${due.id} skipped: ${e.code}.`);
          }
          continue;
        }
        await this.queue.enqueue(
          { type: due.jobType, dedupeKey: `schedule:${due.nextRunAt.toISOString()}` },
          tx,
        );
        await this.schedules.advance(tx, due.id, next);
        enqueued += 1;
      }
      return enqueued;
    });
    this.inFlight = run;
    const clear = (): void => {
      if (this.inFlight === run) this.inFlight = null;
    };
    run.then(clear, clear);
    return run;
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // A tick is one short transaction: let it commit or roll back before the client closes.
    if (this.inFlight) await this.inFlight.catch(() => 0);
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private schedule(ms: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => void this.run(), ms);
  }

  private async run(): Promise<void> {
    this.timer = null;
    try {
      await this.tick();
    } catch (e) {
      this.logger.error(`Scheduler tick failed: ${errorClassOf(e)}.`);
    }
    this.schedule(this.timings.schedulerMs);
  }
}
