import 'reflect-metadata';
import { PrismaService } from '../database/prisma.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { buildJobErrorLogEntry } from './job-error.js';
import { JobScheduleRepository } from './job-schedule.repository.js';
import { JobsRepository, type ClaimedJob, type ReclaimFailedLog } from './jobs.repository.js';

// FS-13 T2 against the real migrations: the queue SQL (docs/plan-fs-13.md, worker design).
describe('JobsRepository and JobScheduleRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let other: PrismaService; // a second connection: a second worker
  let repo: JobsRepository;
  let repo2: JobsRepository;

  const row = async (id: string) =>
    (
      await db.prisma.$queryRawUnsafe<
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

  const RECLAIM_LOG: ReclaimFailedLog = {
    environment: 'test',
    code: 'JOB_FAILED',
    errorClass: 'LeaseExpired',
  };

  const failLog = (job: { id: string }, thrown: unknown = new Error('boom')) =>
    buildJobErrorLogEntry({
      id: job.id,
      type: 'test.echo',
      attempts: 1,
      thrown,
      environment: 'test',
    });

  const errorLogs = () =>
    db.prisma.$queryRawUnsafe<
      {
        code: string;
        error_class: string;
        entity_ref: string;
        payload: unknown;
        environment: string;
      }[]
    >(`select code, error_class, entity_ref, payload, environment from error_log order by id`);

  const expire = (id: string) =>
    db.prisma.$executeRawUnsafe(
      `update jobs set updated_at = now() - interval '10 minutes' where id = $1::bigint`,
      id,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    other = new PrismaService(db.url);
    repo = new JobsRepository(db.prisma);
    repo2 = new JobsRepository(other);
  });

  afterAll(async () => {
    await other.$disconnect();
    await db.drop();
  });

  beforeEach(async () => {
    await db.prisma.$executeRawUnsafe('delete from jobs');
    await db.prisma.$executeRawUnsafe('delete from job_schedule');
    await db.prisma.$executeRawUnsafe('delete from error_log');
  });

  describe('enqueue and dedupe', () => {
    it('an open job with the same type and key is returned instead of a second one', async () => {
      const a = await repo.enqueue({ type: 'test.echo', dedupeKey: 'k1', payload: { n: 1 } });
      const b = await repo.enqueue({ type: 'test.echo', dedupeKey: 'k1', payload: { n: 2 } });
      expect(a.coalesced).toBe(false);
      expect(b).toEqual({ id: a.id, coalesced: true });
      // The same key under another type is a different job.
      const c = await repo.enqueue({ type: 'test.other', dedupeKey: 'k1' });
      expect(c.coalesced).toBe(false);
      expect(c.id).not.toBe(a.id);
    });

    it('a Running job still coalesces (decision 4); a Done or Failed key accepts a new job', async () => {
      const a = await repo.enqueue({ type: 'test.echo', dedupeKey: 'k2' });
      const claimed = await repo.claim();
      expect(claimed?.id).toBe(a.id);
      expect(await repo.enqueue({ type: 'test.echo', dedupeKey: 'k2' })).toEqual({
        id: a.id,
        coalesced: true,
      });
      expect(await repo.complete(claimed!)).toBe(true);
      const b = await repo.enqueue({ type: 'test.echo', dedupeKey: 'k2' });
      expect(b.coalesced).toBe(false);
      expect(b.id).not.toBe(a.id);
      const claimedB = await repo.claim();
      expect(await repo.fail(claimedB!, 'Error', failLog(claimedB!))).toBe(true);
      expect((await repo.enqueue({ type: 'test.echo', dedupeKey: 'k2' })).coalesced).toBe(false);
    });

    it('a null key is never deduplicated', async () => {
      const a = await repo.enqueue({ type: 'test.echo' });
      const b = await repo.enqueue({ type: 'test.echo', dedupeKey: null });
      expect(a.id).not.toBe(b.id);
      expect(b.coalesced).toBe(false);
    });

    it('two connections enqueueing the same key at once leave one open job', async () => {
      const [a, b] = await Promise.all([
        repo.enqueue({ type: 'test.echo', dedupeKey: 'race' }),
        repo2.enqueue({ type: 'test.echo', dedupeKey: 'race' }),
      ]);
      expect(a.id).toBe(b.id);
      expect([a.coalesced, b.coalesced].sort()).toEqual([false, true]);
    });

    it('runAfter in the future keeps the job out of the claim', async () => {
      await repo.enqueue({ type: 'test.echo', runAfter: new Date(Date.now() + 3_600_000) });
      expect(await repo.claim()).toBeNull();
    });
  });

  describe('claim', () => {
    it('moves the job to Running, counts the attempt and bumps row_version', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo', payload: { n: 7 } });
      const job = await repo.claim();
      expect(job).toEqual({
        id,
        type: 'test.echo',
        dedupeKey: null,
        payload: { n: 7 },
        attempts: 1,
        maxAttempts: 3,
        cursor: null,
        rowVersion: 2,
      });
      expect((await row(id)).status).toBe('Running');
      expect(await repo.claim()).toBeNull();
    });

    it('two claimers on two connections never get the same job', async () => {
      const ids = new Set<string>();
      for (let i = 0; i < 20; i += 1) ids.add((await repo.enqueue({ type: 'test.echo' })).id);
      const got: string[] = [];
      const drain = async (r: JobsRepository): Promise<void> => {
        for (;;) {
          const job = await r.claim();
          if (!job) return;
          got.push(job.id);
        }
      };
      await Promise.all([drain(repo), drain(repo2)]);
      expect(got.length).toBe(20);
      expect(new Set(got)).toEqual(ids);
    });
  });

  describe('fencing (decision A)', () => {
    it('heartbeat and checkpoint renew the lease and save the cursor without bumping row_version', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      await db.prisma.$executeRawUnsafe(
        `update jobs set updated_at = now() - interval '1 hour' where id = $1::bigint`,
        id,
      );
      expect(await repo.heartbeat(job)).toBe(true);
      expect(await repo.checkpoint(job, 'step-2')).toBe(true);
      const r = await row(id);
      expect(r.row_version).toBe(job.rowVersion);
      expect(r.cursor).toBe('step-2');
      // The heartbeat renewed the lease, so a reclaim leaves the job alone.
      expect(await repo.reclaimStale(300, 'LeaseExpired', RECLAIM_LOG)).toEqual([]);
    });

    it('a write with a stale row_version changes zero rows', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      const stale = { id, rowVersion: job.rowVersion - 1 };
      expect(await repo.heartbeat(stale)).toBe(false);
      expect(await repo.checkpoint(stale, 'x')).toBe(false);
      expect(await repo.complete(stale)).toBe(false);
      expect(await repo.retry(stale, 60, 'Error')).toBe(false);
      expect(await repo.fail(stale, 'Error', failLog(stale))).toBe(false);
      expect(await repo.release(stale)).toBe(false);
      const r = await row(id);
      expect(r).toMatchObject({ status: 'Running', row_version: job.rowVersion, cursor: null });
      // The fenced-out fail wrote no error_log row either.
      expect(await errorLogs()).toEqual([]);
    });

    it('fail turns the job Failed and writes its error_log row in the same statement (decision B)', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      expect(await repo.fail(job, 'Error', failLog(job))).toBe(true);
      expect(await row(id)).toMatchObject({
        status: 'Failed',
        last_error: 'Error',
        row_version: job.rowVersion + 1,
      });
      expect(await errorLogs()).toEqual([
        {
          code: 'JOB_FAILED',
          error_class: 'Error',
          entity_ref: `job:${id}`,
          payload: { job_type: 'test.echo', attempts: 1 },
          environment: 'test',
        },
      ]);
    });

    it('fail is all or nothing: when the error_log insert is refused, the job stays Running', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job: ClaimedJob = (await repo.claim())!;
      // error_class '' breaks the error_log CHECK, so the insert fails inside the statement.
      const bad = { ...failLog(job), errorClass: '' };
      await expect(repo.fail(job, 'Error', bad)).rejects.toThrow();
      expect(await row(id)).toMatchObject({ status: 'Running', row_version: job.rowVersion });
      expect(await errorLogs()).toEqual([]);
      // The holder can still finish it.
      expect(await repo.fail(job, 'Error', failLog(job))).toBe(true);
      expect(await errorLogs()).toHaveLength(1);
    });

    it('state changes bump row_version: retry is due after the back-off, keeps the cursor', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      await repo.checkpoint(job, 'c1');
      expect(await repo.retry(job, 120, 'x'.repeat(900))).toBe(true);
      const r = await row(id);
      expect(r.status).toBe('Pending');
      expect(r.row_version).toBe(job.rowVersion + 1);
      expect(r.cursor).toBe('c1');
      expect(r.last_error).toHaveLength(500);
      expect(r.due_in).toBeGreaterThan(110);
      expect(r.due_in).toBeLessThanOrEqual(120);
    });

    it('release gives the attempt back, keeps the cursor and makes the job due now', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      await repo.checkpoint(job, 'half');
      expect(await repo.release(job)).toBe(true);
      expect(await row(id)).toMatchObject({ status: 'Pending', attempts: 0, cursor: 'half' });
      expect((await repo.claim())?.cursor).toBe('half');
    });
  });

  describe('reclaimStale', () => {
    it('moves an expired Running job back to Pending with its cursor; the old holder is fenced out', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      const job = (await repo.claim())!;
      await repo.checkpoint(job, 'c7');
      await db.prisma.$executeRawUnsafe(
        `update jobs set updated_at = now() - interval '10 minutes' where id = $1::bigint`,
        id,
      );
      expect(await repo2.reclaimStale(300, 'LeaseExpired', RECLAIM_LOG)).toEqual([
        { id, type: 'test.echo', status: 'Pending', attempts: 1 },
      ]);
      expect(await repo.heartbeat(job)).toBe(false);
      expect(await repo.checkpoint(job, 'late')).toBe(false);
      expect(await repo.complete(job)).toBe(false);
      const again = (await repo2.claim())!;
      expect(again).toMatchObject({ id, cursor: 'c7', attempts: 2 });
    });

    it('turns an expired job Failed when its attempts are used up', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      await db.prisma.$executeRawUnsafe(
        `update jobs set max_attempts = 1 where id = $1::bigint`,
        id,
      );
      await repo.claim();
      await db.prisma.$executeRawUnsafe(
        `update jobs set updated_at = now() - interval '10 minutes' where id = $1::bigint`,
        id,
      );
      expect(await repo.reclaimStale(300, 'LeaseExpired', RECLAIM_LOG)).toEqual([
        { id, type: 'test.echo', status: 'Failed', attempts: 1 },
      ]);
      expect(await row(id)).toMatchObject({ status: 'Failed', last_error: 'LeaseExpired' });
      expect(await errorLogs()).toEqual([
        {
          code: 'JOB_FAILED',
          error_class: 'LeaseExpired',
          entity_ref: `job:${id}`,
          payload: { job_type: 'test.echo', attempts: 1 },
          environment: 'test',
        },
      ]);
    });

    it('one reclaim that fails several jobs writes one error_log row for each, and none for a requeued job', async () => {
      const ids: string[] = [];
      for (const type of ['test.a', 'test.b', 'test.c']) {
        const { id } = await repo.enqueue({ type });
        ids.push(id);
      }
      const [a, b, c] = ids as [string, string, string];
      await db.prisma.$executeRawUnsafe(
        `update jobs set max_attempts = 1 where id in ($1::bigint, $2::bigint)`,
        a,
        b,
      );
      for (let i = 0; i < 3; i += 1) await repo.claim();
      for (const id of ids) await expire(id);
      expect(await repo2.reclaimStale(300, 'LeaseExpired', RECLAIM_LOG)).toEqual([
        { id: a, type: 'test.a', status: 'Failed', attempts: 1 },
        { id: b, type: 'test.b', status: 'Failed', attempts: 1 },
        { id: c, type: 'test.c', status: 'Pending', attempts: 1 },
      ]);
      const logs = await errorLogs();
      expect(logs.map((l) => l.entity_ref).sort()).toEqual([`job:${a}`, `job:${b}`].sort());
      expect(logs.map((l) => l.payload)).toEqual(
        expect.arrayContaining([
          { job_type: 'test.a', attempts: 1 },
          { job_type: 'test.b', attempts: 1 },
        ]),
      );
    });

    it('reclaim is all or nothing: when an error_log insert is refused, no job moves', async () => {
      const { id } = await repo.enqueue({ type: 'test.echo' });
      await db.prisma.$executeRawUnsafe(
        `update jobs set max_attempts = 1 where id = $1::bigint`,
        id,
      );
      const job = (await repo.claim())!;
      await expire(id);
      await expect(
        repo.reclaimStale(300, 'LeaseExpired', { ...RECLAIM_LOG, errorClass: '' }),
      ).rejects.toThrow();
      expect(await row(id)).toMatchObject({ status: 'Running', row_version: job.rowVersion });
      expect(await errorLogs()).toEqual([]);
    });
  });

  describe('JobScheduleRepository', () => {
    const sched = new JobScheduleRepository();

    it('locks due active rows, skips rows another transaction holds, and advances a row', async () => {
      await db.prisma.$executeRawUnsafe(
        `insert into job_schedule (job_type, cadence, next_run_at, is_active) values
           ('test.a', 'every:5', now() - interval '1 minute', true),
           ('test.b', 'every:5', now() + interval '1 hour', true),
           ('test.c', 'every:5', now() - interval '1 minute', false)`,
      );
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let firstSaw: string[] = [];
      let entered!: () => void;
      const ready = new Promise<void>((r) => (entered = r));
      const first = db.prisma.$transaction(async (tx) => {
        firstSaw = (await sched.lockDue(tx)).map((d) => d.jobType);
        entered();
        await held;
      });
      await ready;
      const secondSaw = await other.$transaction(async (tx) => sched.lockDue(tx));
      release();
      await first;
      expect(firstSaw).toEqual(['test.a']);
      expect(secondSaw).toEqual([]);

      const next = new Date(Date.now() + 300_000);
      await db.prisma.$transaction(async (tx) => {
        const [due] = await sched.lockDue(tx);
        await sched.advance(tx, due!.id, next);
      });
      const [r] = await db.prisma.$queryRawUnsafe<
        { next_run_at: Date; last_run_at: Date | null; row_version: number }[]
      >(`select next_run_at, last_run_at, row_version from job_schedule where job_type = 'test.a'`);
      expect(new Date(r!.next_run_at).getTime()).toBe(next.getTime());
      expect(r!.last_run_at).not.toBeNull();
      expect(r!.row_version).toBe(2);
    });

    it('refuses the root client (it needs the scheduler transaction)', async () => {
      await expect(sched.lockDue(db.prisma as never)).rejects.toThrow(/transaction client/);
    });
  });
});
