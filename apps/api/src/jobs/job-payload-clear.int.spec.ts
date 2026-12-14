import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { JobHandlerRegistry } from './job-handler.registry.js';
import { DEFAULT_JOB_TIMINGS } from './job-timings.js';
import { JobWorkerService } from './job-worker.service.js';
import { JobsRepository } from './jobs.repository.js';

// FS-17 (decision 2): a job type registered with clearPayloadWhenFinished loses its payload in the
// statement that marks it Done or Failed (also through the stale-lease reclaim); a retry keeps it, and
// every other type keeps its payload as before. One job at a time, so each claim takes the job below.
describe('job payload cleared when finished (integration, real PostgreSQL; FS-17)', () => {
  let db: TestDatabase;
  let repo: JobsRepository;
  let registry: JobHandlerRegistry;
  let worker: JobWorkerService;
  let outcome: 'ok' | 'throw' = 'ok';

  const payloadOf = async (id: string) =>
    (
      await db.prisma.$queryRawUnsafe<{ status: string; payload: unknown }[]>(
        `select status, payload from jobs where id = $1::bigint`,
        id,
      )
    )[0]!;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    repo = new JobsRepository(db.prisma);
    registry = new JobHandlerRegistry();
    const handler = (): Promise<void> =>
      outcome === 'ok' ? Promise.resolve() : Promise.reject(new Error('boom'));
    registry.register('test.sensitive', handler, { clearPayloadWhenFinished: true });
    registry.register('test.plain', handler);
    worker = new JobWorkerService(
      repo,
      registry,
      { ...DEFAULT_JOB_TIMINGS, heartbeatMs: 3_600_000 },
      'test',
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('the registry lists only the clearing types', () => {
    expect(registry.clearsPayload('test.sensitive')).toBe(true);
    expect(registry.clearsPayload('test.plain')).toBe(false);
    expect(registry.payloadClearingTypes()).toEqual(['test.sensitive']);
  });

  it('Done: a clearing type loses its payload; another type keeps it', async () => {
    outcome = 'ok';
    const a = await repo.enqueue({ type: 'test.sensitive', payload: { token: 'x' } });
    expect(await worker.runOnce()).toBe(true);
    expect(await payloadOf(a.id)).toEqual({ status: 'Done', payload: null });
    const b = await repo.enqueue({ type: 'test.plain', payload: { keep: 1 } });
    expect(await worker.runOnce()).toBe(true);
    expect(await payloadOf(b.id)).toEqual({ status: 'Done', payload: { keep: 1 } });
  });

  it('a retry keeps the payload; the final failure clears it', async () => {
    outcome = 'throw';
    const a = await repo.enqueue({ type: 'test.sensitive', payload: { token: 'y' } });
    await db.prisma.$executeRawUnsafe(
      `update jobs set max_attempts = 2 where id = $1::bigint`,
      a.id,
    );
    expect(await worker.runOnce()).toBe(true);
    expect(await payloadOf(a.id)).toEqual({ status: 'Pending', payload: { token: 'y' } });
    await db.prisma.$executeRawUnsafe(
      `update jobs set run_after = now() where id = $1::bigint`,
      a.id,
    );
    expect(await worker.runOnce()).toBe(true);
    expect(await payloadOf(a.id)).toEqual({ status: 'Failed', payload: null });
  });

  it('the stale-lease reclaim clears the payload only when it turns a clearing type Failed', async () => {
    const a = await repo.enqueue({ type: 'test.sensitive', payload: { token: 'z' } });
    const b = await repo.enqueue({ type: 'test.plain', payload: { keep: 2 } });
    await db.prisma.$executeRawUnsafe(
      `update jobs set max_attempts = 1 where id = any($1::bigint[])`,
      [a.id, b.id],
    );
    await repo.claim();
    await repo.claim();
    await db.prisma.$executeRawUnsafe(
      `update jobs set updated_at = now() - interval '10 minutes' where id = any($1::bigint[])`,
      [a.id, b.id],
    );
    const moved = await repo.reclaimStale(
      300,
      'LeaseExpired',
      { environment: 'test', code: 'JOB_FAILED', errorClass: 'LeaseExpired' },
      registry.payloadClearingTypes(),
    );
    expect(moved.map((m) => m.status)).toEqual(['Failed', 'Failed']);
    expect(await payloadOf(a.id)).toEqual({ status: 'Failed', payload: null });
    expect(await payloadOf(b.id)).toEqual({ status: 'Failed', payload: { keep: 2 } });
  });
});
