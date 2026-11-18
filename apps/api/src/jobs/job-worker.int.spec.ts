import 'reflect-metadata';
import { Test, type TestingModule } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { PrismaService } from '../database/prisma.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { JobHandlerRegistry, LeaseLostError, type JobHandler } from './job-handler.registry.js';
import { JobScheduleRepository } from './job-schedule.repository.js';
import { JobSchedulerService } from './job-scheduler.service.js';
import { DEFAULT_JOB_TIMINGS, JOB_TIMINGS, type JobTimings } from './job-timings.js';
import { JobWorkerService } from './job-worker.service.js';
import { JobsModule } from './jobs.module.js';
import { JobsRepository, type ClaimedJob } from './jobs.repository.js';

// FS-13 T3: the PLAN acceptance items against a real PostgreSQL, with two connections where two
// workers or two schedulers are needed. The handlers below are the test job type only.
describe('JobWorkerService and JobSchedulerService (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let other: PrismaService; // second worker / scheduler
  let observer: PrismaService; // reads pg_stat_activity while a handler runs

  const FAST: JobTimings = {
    leaseSeconds: 300,
    heartbeatMs: 3_600_000, // no heartbeat unless a test wants one
    graceMs: 300,
    pollMs: 20,
    schedulerMs: 3_600_000,
  };

  const makeWorker = (
    prisma: PrismaService,
    registry: JobHandlerRegistry,
    timings: Partial<JobTimings> = {},
  ): JobWorkerService =>
    new JobWorkerService(new JobsRepository(prisma), registry, { ...FAST, ...timings }, 'test');

  const makeScheduler = (prisma: PrismaService): JobSchedulerService =>
    new JobSchedulerService(
      new UnitOfWork(prisma),
      new JobScheduleRepository(),
      new JobsRepository(prisma),
      FAST,
    );

  const job = async (id: string) =>
    (
      await observer.$queryRawUnsafe<
        {
          status: string;
          attempts: number;
          row_version: number;
          cursor: string | null;
          last_error: string | null;
          due_in: number;
        }[]
      >(
        `select status, attempts, row_version, cursor, last_error,
           extract(epoch from (run_after - now()))::float8 as due_in
         from jobs where id = $1::bigint`,
        id,
      )
    )[0]!;

  const errorLogs = () =>
    observer.$queryRawUnsafe<
      {
        code: string;
        error_class: string;
        entity_ref: string;
        message: string | null;
        payload: unknown;
        http_status: number | null;
        environment: string;
        row: string;
      }[]
    >(
      `select code, error_class, entity_ref, message, payload, http_status, environment,
         to_jsonb(e)::text as row
       from error_log e order by id`,
    );

  const makeDue = (id: string) =>
    observer.$executeRawUnsafe(`update jobs set run_after = now() where id = $1::bigint`, id);

  const expireLease = (id: string) =>
    observer.$executeRawUnsafe(
      `update jobs set updated_at = now() - interval '10 minutes' where id = $1::bigint`,
      id,
    );

  const until = async (check: () => Promise<boolean>, ms = 5000): Promise<void> => {
    const end = Date.now() + ms;
    while (!(await check())) {
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 10));
    }
  };

  beforeAll(async () => {
    db = await setUpTestDatabase();
    other = new PrismaService(db.url);
    observer = new PrismaService(db.url);
  });

  afterAll(async () => {
    await other.$disconnect();
    await observer.$disconnect();
    await db.drop();
  });

  beforeEach(async () => {
    await observer.$executeRawUnsafe('delete from jobs');
    await observer.$executeRawUnsafe('delete from job_schedule');
    await observer.$executeRawUnsafe('delete from error_log');
  });

  it('runs a job to Done; the handler gets the payload and attempt', async () => {
    const registry = new JobHandlerRegistry();
    const seen: unknown[] = [];
    registry.register('test.echo', async (ctx) => {
      seen.push({ payload: ctx.payload, attempt: ctx.attempt, cursor: ctx.cursor });
    });
    const worker = makeWorker(db.prisma, registry);
    const { id } = await new JobsRepository(db.prisma).enqueue({
      type: 'test.echo',
      payload: { n: 1 },
    });
    expect(await worker.runOnce()).toBe(true);
    expect(await worker.runOnce()).toBe(false);
    expect(seen).toEqual([{ payload: { n: 1 }, attempt: 1, cursor: null }]);
    expect(await job(id)).toMatchObject({ status: 'Done', attempts: 1, last_error: null });
  });

  it('holds no transaction and no lock on jobs while the handler runs (no lock across I/O)', async () => {
    const registry = new JobHandlerRegistry();
    let open = -1;
    let locks = -1;
    registry.register('test.io', async (ctx) => {
      await ctx.checkpoint('before-io');
      // Stand-in for an email or file call: look at every other connection to this database.
      const [a] = await observer.$queryRawUnsafe<{ n: number }[]>(
        `select count(*)::int as n from pg_stat_activity
         where datname = current_database() and pid <> pg_backend_pid() and xact_start is not null`,
      );
      const [l] = await observer.$queryRawUnsafe<{ n: number }[]>(
        `select count(*)::int as n from pg_locks
         where relation in ('jobs'::regclass, 'job_schedule'::regclass) and pid <> pg_backend_pid()`,
      );
      open = a!.n;
      locks = l!.n;
    });
    const worker = makeWorker(db.prisma, registry);
    await new JobsRepository(db.prisma).enqueue({ type: 'test.io' });
    expect(await worker.runOnce()).toBe(true);
    expect(open).toBe(0);
    expect(locks).toBe(0);
  });

  it('a failed job retries with back-off (60 s, 120 s), then becomes Failed and writes one error_log row', async () => {
    const registry = new JobHandlerRegistry();
    registry.register('test.fail', async () => {
      // A library error whose message could echo data: never stored.
      throw new Error('row value Juan dela Cruz 0917');
    });
    const worker = makeWorker(db.prisma, registry);
    const { id } = await new JobsRepository(db.prisma).enqueue({
      type: 'test.fail',
      payload: { employee_name: 'Juan' },
    });

    expect(await worker.runOnce()).toBe(true);
    let r = await job(id);
    expect(r).toMatchObject({ status: 'Pending', attempts: 1, last_error: 'Error' });
    expect(r.due_in).toBeGreaterThan(55);
    expect(r.due_in).toBeLessThanOrEqual(60);
    expect(await worker.runOnce()).toBe(false); // not due yet

    await makeDue(id);
    expect(await worker.runOnce()).toBe(true);
    r = await job(id);
    expect(r).toMatchObject({ status: 'Pending', attempts: 2 });
    expect(r.due_in).toBeGreaterThan(115);
    expect(r.due_in).toBeLessThanOrEqual(120);
    expect(await errorLogs()).toEqual([]);

    await makeDue(id);
    expect(await worker.runOnce()).toBe(true);
    expect(await job(id)).toMatchObject({ status: 'Failed', attempts: 3, last_error: 'Error' });
    const logs = await errorLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      code: 'JOB_FAILED',
      error_class: 'Error',
      entity_ref: `job:${id}`,
      message: null,
      payload: { job_type: 'test.fail', attempts: 3 },
      http_status: null,
      environment: 'test',
    });
    expect(logs[0]!.row).not.toMatch(/Juan|0917/);
  });

  it("a typed AppError's message is kept in last_error and error_log", async () => {
    const registry = new JobHandlerRegistry();
    registry.register('test.typed', async () => {
      throw errors.make('BUSY', 'The store is busy.');
    });
    const worker = makeWorker(db.prisma, registry);
    const { id } = await new JobsRepository(db.prisma).enqueue({ type: 'test.typed' });
    await observer.$executeRawUnsafe(`update jobs set max_attempts = 1 where id = $1::bigint`, id);
    await worker.runOnce();
    expect(await job(id)).toMatchObject({
      status: 'Failed',
      last_error: 'AppError: The store is busy.',
    });
    expect((await errorLogs())[0]).toMatchObject({
      error_class: 'AppError',
      message: 'The store is busy.',
    });
  });

  it('a job type with no handler counts as a failed attempt', async () => {
    const worker = makeWorker(db.prisma, new JobHandlerRegistry());
    const { id } = await new JobsRepository(db.prisma).enqueue({ type: 'test.unknown' });
    await worker.runOnce();
    expect(await job(id)).toMatchObject({
      status: 'Pending',
      attempts: 1,
      last_error: 'UnknownJobTypeError',
    });
  });

  it('a crash mid-job resumes from its cursor on another worker; the old worker then writes nothing (decision A)', async () => {
    const done: string[] = [];
    let crashed!: () => void;
    const crashedNow = new Promise<void>((r) => (crashed = r));
    let wake!: () => void;
    const woken = new Promise<void>((r) => (wake = r));
    let lateCheckpoint: unknown = null;

    // Worker A does steps 1 and 2, then hangs (a crash, as far as the queue can tell).
    const registryA = new JobHandlerRegistry();
    registryA.register('test.steps', async (ctx) => {
      for (let step = Number(ctx.cursor ?? 0) + 1; step <= 4; step += 1) {
        done.push(`A${step}`);
        await ctx.checkpoint(String(step));
        if (step === 2) {
          crashed();
          await woken;
          try {
            await ctx.checkpoint('3');
          } catch (e) {
            lateCheckpoint = e;
          }
          return; // then A tries to complete: fenced out too
        }
      }
    });
    const registryB = new JobHandlerRegistry();
    const resumedFrom: (string | null)[] = [];
    registryB.register('test.steps', async (ctx) => {
      resumedFrom.push(ctx.cursor);
      for (let step = Number(ctx.cursor ?? 0) + 1; step <= 4; step += 1) {
        done.push(`B${step}`);
        await ctx.checkpoint(String(step));
      }
    });
    const workerA = makeWorker(db.prisma, registryA);
    const workerB = makeWorker(other, registryB);

    const { id } = await new JobsRepository(db.prisma).enqueue({ type: 'test.steps' });
    const runA = workerA.runOnce();
    await crashedNow;
    await expireLease(id); // no heartbeat for longer than the lease

    expect(await workerB.runOnce()).toBe(true);
    expect(resumedFrom).toEqual(['2']);
    const afterB = await job(id);
    expect(afterB).toMatchObject({ status: 'Done', attempts: 2, cursor: '4' });

    wake();
    await runA;
    expect(lateCheckpoint).toBeInstanceOf(LeaseLostError);
    expect(done).toEqual(['A1', 'A2', 'B3', 'B4']);
    // A's checkpoint and finish changed nothing.
    expect(await job(id)).toEqual({ ...afterB, due_in: expect.any(Number) as number });
    expect(await errorLogs()).toEqual([]);
  });

  it('the old worker’s heartbeat after a reclaim changes nothing and aborts its handler', async () => {
    let aborted = false;
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    const registry = new JobHandlerRegistry();
    registry.register('test.wait', async (ctx) => {
      started();
      await new Promise<void>((r) => ctx.signal.addEventListener('abort', () => r()));
      aborted = true;
    });
    const repo = new JobsRepository(other);
    const workerA = makeWorker(db.prisma, registry, { heartbeatMs: 25 });
    const { id } = await repo.enqueue({ type: 'test.wait' });
    const runA = workerA.runOnce();
    await running;
    // Another worker reclaims and claims it (as if A had stalled past the lease). A's 25 ms
    // heartbeat can renew the lease between the expiry and the reclaim, so repeat until the reclaim
    // really moved the job, and check that before waiting on A.
    let reclaimed: Awaited<ReturnType<JobsRepository['reclaimStale']>> = [];
    for (let i = 0; i < 50 && reclaimed.length === 0; i += 1) {
      await expireLease(id);
      reclaimed = await repo.reclaimStale(300, 'LeaseExpired', {
        environment: 'test',
        code: 'JOB_FAILED',
        errorClass: 'LeaseExpired',
      });
    }
    expect(reclaimed).toEqual([{ id, type: 'test.wait', status: 'Pending', attempts: 1 }]);
    const b = (await repo.claim())!;
    await runA; // A's next heartbeat finds the fence gone and aborts the handler
    expect(aborted).toBe(true);
    expect(await job(id)).toMatchObject({ status: 'Running', row_version: b.rowVersion });
  });

  it('a claim in flight when stop() begins is released, not run', async () => {
    let ran = false;
    const registry = new JobHandlerRegistry();
    registry.register('test.echo', () => {
      ran = true;
      return Promise.resolve();
    });
    const ref: { worker?: JobWorkerService } = {};
    let stopping: Promise<void> | null = null;
    class StopDuringClaim extends JobsRepository {
      override async claim(): Promise<ClaimedJob | null> {
        const claimed = await super.claim();
        stopping = ref.worker!.stop(); // shutdown starts while the claim is in flight
        return claimed;
      }
    }
    const worker = new JobWorkerService(new StopDuringClaim(db.prisma), registry, FAST, 'test');
    ref.worker = worker;
    const { id } = await new JobsRepository(observer).enqueue({ type: 'test.echo' });
    expect(await worker.runOnce()).toBe(false);
    await stopping;
    expect(ran).toBe(false);
    expect(await job(id)).toMatchObject({ status: 'Pending', attempts: 0 });
  });

  it('a complete() error is not a failed attempt: the job stays Running for the lease reclaim', async () => {
    let runs = 0;
    const registry = new JobHandlerRegistry();
    registry.register('test.echo', () => {
      runs += 1;
      return Promise.resolve();
    });
    class CompleteThrows extends JobsRepository {
      override complete(): Promise<boolean> {
        return Promise.reject(new Error('database down'));
      }
    }
    const worker = new JobWorkerService(new CompleteThrows(db.prisma), registry, FAST, 'test');
    const { id } = await new JobsRepository(observer).enqueue({ type: 'test.echo' });
    expect(await worker.runOnce()).toBe(true);
    expect(runs).toBe(1);
    expect(await job(id)).toMatchObject({ status: 'Running', attempts: 1, last_error: null });
    expect(await errorLogs()).toEqual([]);
  });

  it('a stale lease with no attempts left becomes Failed and writes error_log (decision B)', async () => {
    const repo = new JobsRepository(db.prisma);
    const { id } = await repo.enqueue({ type: 'test.echo' });
    await observer.$executeRawUnsafe(`update jobs set max_attempts = 1 where id = $1::bigint`, id);
    await repo.claim();
    await expireLease(id);
    const worker = makeWorker(other, new JobHandlerRegistry());
    expect(await worker.runOnce()).toBe(false);
    expect(await job(id)).toMatchObject({ status: 'Failed', last_error: 'LeaseExpired' });
    const logs = await errorLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      code: 'JOB_FAILED',
      error_class: 'LeaseExpired',
      entity_ref: `job:${id}`,
      message: null,
      payload: { job_type: 'test.echo', attempts: 1 },
    });
  });

  it('two workers on one queue run every job exactly once', async () => {
    const ran: string[] = [];
    const handler: JobHandler = async (ctx) => {
      ran.push(ctx.id);
      await new Promise((r) => setTimeout(r, 5));
    };
    const ra = new JobHandlerRegistry();
    const rb = new JobHandlerRegistry();
    ra.register('test.many', handler);
    rb.register('test.many', handler);
    const a = makeWorker(db.prisma, ra);
    const b = makeWorker(other, rb);
    const repo = new JobsRepository(db.prisma);
    const ids: string[] = [];
    for (let i = 0; i < 12; i += 1) ids.push((await repo.enqueue({ type: 'test.many' })).id);
    const drain = async (w: JobWorkerService): Promise<void> => {
      while (await w.runOnce());
    };
    await Promise.all([drain(a), drain(b)]);
    expect(ran.sort()).toEqual([...ids].sort());
    const [n] = await observer.$queryRawUnsafe<{ n: number }[]>(
      `select count(*)::int as n from jobs where status = 'Done' and attempts = 1`,
    );
    expect(n!.n).toBe(12);
  });

  describe('scheduler', () => {
    it('two schedulers on one due row enqueue one job and advance the row once', async () => {
      await observer.$executeRawUnsafe(
        `insert into job_schedule (job_type, cadence, next_run_at)
         values ('test.digest', 'every:15', now() - interval '2 hours')`,
      );
      const [slot] = await observer.$queryRawUnsafe<{ next_run_at: Date }[]>(
        `select next_run_at from job_schedule`,
      );
      const counts = await Promise.all([
        makeScheduler(db.prisma).tick(),
        makeScheduler(other).tick(),
      ]);
      expect(counts.sort()).toEqual([0, 1]);
      // Run both again: nothing is due any more.
      expect(await makeScheduler(db.prisma).tick()).toBe(0);
      expect(await makeScheduler(other).tick()).toBe(0);
      const queued = await observer.$queryRawUnsafe<{ type: string; dedupe_key: string }[]>(
        `select type, dedupe_key from jobs`,
      );
      expect(queued).toEqual([
        {
          type: 'test.digest',
          dedupe_key: `schedule:${new Date(slot!.next_run_at).toISOString()}`,
        },
      ]);
      const [row] = await observer.$queryRawUnsafe<
        { minutes_ahead: number; row_version: number; ran: boolean }[]
      >(
        `select extract(epoch from (next_run_at - now()))::float8 / 60 as minutes_ahead,
           row_version, last_run_at is not null as ran from job_schedule`,
      );
      // Missed slots are not replayed: one job, next slot 15 minutes after now.
      expect(row!.minutes_ahead).toBeGreaterThan(14.5);
      expect(row!.minutes_ahead).toBeLessThanOrEqual(15);
      expect(row!.row_version).toBe(2);
      expect(row!.ran).toBe(true);
    });

    it('a repeat of the same slot is coalesced by the dedupe key', async () => {
      await observer.$executeRawUnsafe(
        `insert into job_schedule (job_type, cadence, next_run_at)
         values ('test.digest', 'daily:02:00', '2026-11-17T18:00:00Z')`,
      );
      await makeScheduler(db.prisma).tick();
      // Put the row back on the same slot (as if a second instance had read it before the advance).
      await observer.$executeRawUnsafe(
        `update job_schedule set next_run_at = '2026-11-17T18:00:00Z'`,
      );
      expect(await makeScheduler(other).tick()).toBe(1);
      const [n] = await observer.$queryRawUnsafe<{ n: number }[]>(
        `select count(*)::int as n from jobs`,
      );
      expect(n!.n).toBe(1);
      const [row] = await observer.$queryRawUnsafe<{ hhmm: string }[]>(
        `select to_char(next_run_at at time zone 'Asia/Manila', 'HH24:MI') as hhmm from job_schedule`,
      );
      expect(row!.hhmm).toBe('02:00');
    });

    it('an unknown cadence is skipped (not advanced, no job), never guessed', async () => {
      await observer.$executeRawUnsafe(
        `insert into job_schedule (job_type, cadence, next_run_at)
         values ('test.bad', 'hourly', now() - interval '1 minute'),
                ('test.good', 'every:5', now() - interval '1 minute')`,
      );
      expect(await makeScheduler(db.prisma).tick()).toBe(1);
      const queued = await observer.$queryRawUnsafe<{ type: string }[]>(`select type from jobs`);
      expect(queued).toEqual([{ type: 'test.good' }]);
      const [bad] = await observer.$queryRawUnsafe<{ row_version: number; ran: boolean }[]>(
        `select row_version, last_run_at is not null as ran from job_schedule where job_type = 'test.bad'`,
      );
      expect(bad).toEqual({ row_version: 1, ran: false });
    });
  });

  describe('shutdown (Nest module close, as enableShutdownHooks does)', () => {
    let moduleRef: TestingModule | null = null;
    const savedUrl = process.env.DATABASE_URL;

    const boot = async (handler: JobHandler): Promise<TestingModule> => {
      process.env.DATABASE_URL = db.url;
      const ref = await Test.createTestingModule({ imports: [JobsModule] })
        .overrideProvider(JOB_TIMINGS)
        .useValue({ ...DEFAULT_JOB_TIMINGS, ...FAST })
        .compile();
      await ref.init();
      ref.get(JobHandlerRegistry).register('test.shutdown', handler);
      ref.get(JobWorkerService).start();
      return ref;
    };

    afterEach(async () => {
      if (moduleRef) await moduleRef.close();
      moduleRef = null;
      process.env.DATABASE_URL = savedUrl;
    });

    it('a job still running after the grace period is released: Pending, cursor kept, attempt given back', async () => {
      let aborted = false;
      moduleRef = await boot(async (ctx) => {
        await ctx.checkpoint('half');
        await new Promise<void>((r) => ctx.signal.addEventListener('abort', () => r()));
        aborted = true;
      });
      const { id } = await new JobsRepository(observer).enqueue({ type: 'test.shutdown' });
      await until(async () => (await job(id)).cursor === 'half');
      await moduleRef.close();
      moduleRef = null;
      expect(aborted).toBe(true);
      expect(await job(id)).toMatchObject({ status: 'Pending', attempts: 0, cursor: 'half' });
      expect((await job(id)).due_in).toBeLessThanOrEqual(0);
    });

    it('a job that finishes within the grace period is completed, and nothing new is claimed', async () => {
      let finish!: () => void;
      const gate = new Promise<void>((r) => (finish = r));
      moduleRef = await boot(async (ctx) => {
        await ctx.checkpoint('start');
        await gate;
      });
      const repo = new JobsRepository(observer);
      const { id } = await repo.enqueue({ type: 'test.shutdown' });
      await until(async () => (await job(id)).cursor === 'start');
      const second = await repo.enqueue({ type: 'test.shutdown' });
      const closing = moduleRef.close();
      setTimeout(finish, 50);
      await closing;
      moduleRef = null;
      expect((await job(id)).status).toBe('Done');
      expect((await job(second.id)).status).toBe('Pending');
    });
  });
});
