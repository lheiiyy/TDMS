import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { UnitOfWork } from '../unit-of-work.js';
import { SeedRefusedError, SeedRunner, type Seed } from './seed-runner.js';

// FS-09 PR 4 (acceptance item 5): the seed framework refuses production, and seeds are idempotent.
describe('SeedRunner (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const count = async () =>
    Number(
      (await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(`select count(*) n from lookups`))[0]!.n,
    );

  // Idempotent seed: a second run changes nothing (insert only when the row is missing).
  const lookupSeed: Seed = {
    name: 'lookup-sample',
    run: async (tx) => {
      await tx.$executeRaw`insert into lookups (id, category, value, label)
        values ('LKP-0001', 'seed-test', 'a', 'A') on conflict do nothing`;
    },
  };

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
  });
  afterAll(async () => {
    await db.drop();
  });

  it.each([['production'], [undefined], [''], ['prod'], ['Production']])(
    'refuses APP_ENV=%p before any query',
    async (env) => {
      let queried = 0;
      const runner = new SeedRunner(env, (fn) => {
        queried += 1;
        return uow.run(fn);
      });
      await expect(runner.run([lookupSeed])).rejects.toBeInstanceOf(SeedRefusedError);
      expect(queried).toBe(0);
      expect(await count()).toBe(0);
    },
  );

  it('runs in test and runs twice without duplicates', async () => {
    const runner = new SeedRunner('test', (fn) => uow.run(fn));
    expect(await runner.run([lookupSeed])).toEqual(['lookup-sample']);
    expect(await runner.run([lookupSeed])).toEqual(['lookup-sample']);
    expect(await count()).toBe(1);
  });

  it('rolls every seed back when one fails', async () => {
    const runner = new SeedRunner('development', (fn) => uow.run(fn));
    const second: Seed = {
      name: 'second',
      run: async (tx) => {
        await tx.$executeRaw`insert into lookups (id, category, value, label)
          values ('LKP-0002', 'seed-test', 'b', 'B')`;
        throw new Error('boom');
      },
    };
    await expect(runner.run([lookupSeed, second])).rejects.toThrow('boom');
    expect(await count()).toBe(1);
  });

  it('refuses duplicate seed names', async () => {
    const runner = new SeedRunner('test', (fn) => uow.run(fn));
    await expect(runner.run([lookupSeed, lookupSeed])).rejects.toThrow('unique');
  });
});
