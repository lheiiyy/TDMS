import 'reflect-metadata';
import { permissionMatrix as matrix } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { SeedRefusedError, SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { permissionMatrixSeed } from './permission-matrix.seed.js';

// FS-18 request item 1 and plan L4: migration 0008, the insert-only table and the idempotent seed.
describe('role_permissions and the permission seed (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const seed = () => permissionMatrixSeed(new IdService(new IdCounterRepository()));
  const count = async () =>
    Number(
      (
        await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(`select count(*) n from role_permissions`)
      )[0]!.n,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    // FS-40-PERMSEED: migration 0026 already loads the matrix. Empty the table first, or the seed under test
    // would skip every cell and these tests would pass without it. The guard is lifted for this delete only.
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(
        `alter table role_permissions disable trigger role_permissions_no_update_delete`,
      ),
      db.prisma.$executeRawUnsafe(`delete from role_permissions`),
      db.prisma.$executeRawUnsafe(
        `alter table role_permissions enable trigger role_permissions_no_update_delete`,
      ),
    ]);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('refuses production before any row is written', async () => {
    const runner = new SeedRunner('production', (fn) => uow.run(fn));
    await expect(runner.run([seed()])).rejects.toBeInstanceOf(SeedRefusedError);
    expect(await count()).toBe(0);
  });

  it('seeds one row per PERM id and role for O, S, M, Sr, A and nothing for SH or AM', async () => {
    await new SeedRunner('test', (fn) => uow.run(fn)).run([seed()]);
    expect(await count()).toBe(matrix.PERM_IDS.length * 5);
    const other = await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `select count(*) n from role_permissions where role_code in ('storehead', 'area')`,
    );
    expect(Number(other[0]!.n)).toBe(0);
  });

  it('is idempotent: a second run changes nothing', async () => {
    const before = await count();
    await new SeedRunner('staging', (fn) => uow.run(fn)).run([seed()]);
    expect(await count()).toBe(before);
  });

  it('is insert-only: update, delete and truncate are refused', async () => {
    await expect(
      db.prisma.$executeRawUnsafe(`update role_permissions set decision = 'allow'`),
    ).rejects.toThrow(/insert-only/);
    await expect(db.prisma.$executeRawUnsafe(`delete from role_permissions`)).rejects.toThrow(
      /insert-only/,
    );
    await expect(db.prisma.$executeRawUnsafe(`truncate role_permissions`)).rejects.toThrow(
      /insert-only/,
    );
  });

  it('refuses an unknown role, a bad PERM code and a bad scope kind', async () => {
    const ins = (role: string, code: string, scope: string) =>
      db.prisma.$executeRawUnsafe(
        `insert into role_permissions (id, role_code, permission_code, scope_kind, decision)
         values ('RPM-999999', '${role}', '${code}', '${scope}', 'allow')`,
      );
    await expect(ins('nobody', 'PERM-010', 'all')).rejects.toThrow();
    await expect(ins('admin', 'PERM-1', 'all')).rejects.toThrow();
    await expect(ins('admin', 'PERM-010', 'team')).rejects.toThrow();
  });
});
