import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { RegionsRepository } from './regions.repository.js';

// FS-29 T2: migration 0011_regions and RegionsRepository against a real PostgreSQL (table rules, cursor
// paging, unique active name without regard to case, versioned update in one statement, scope refusal).
describe('migration 0011_regions and RegionsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new RegionsRepository();
  const ALL = scopes.SCOPE_ALL;
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await uow.run(async (tx) => {
      for (const [id, name] of [
        ['REG-0001', 'North'],
        ['REG-0002', 'South'],
        ['REG-0003', 'East'],
      ])
        await repo.insert(tx, { id, name }, 'USR-0001');
    });
    await exec(`update regions set status = 'inactive' where id = 'REG-0003'`);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('table rules: id format, name 1 to 80 and not blank, status, row_version, user keys', async () => {
    await expect(exec(`insert into regions (id, name) values ('REG-01', 'X')`)).rejects.toThrow(
      /regions_id_format/,
    );
    await expect(exec(`insert into regions (id, name) values ('REG-0009', '')`)).rejects.toThrow(
      /regions_name_length/,
    );
    await expect(
      exec(`insert into regions (id, name) values ('REG-0009', repeat('x', 81))`),
    ).rejects.toThrow(/regions_name_length/);
    await expect(exec(`insert into regions (id, name) values ('REG-0009', '  ')`)).rejects.toThrow(
      /regions_name_not_blank/,
    );
    await expect(
      exec(`insert into regions (id, name, status) values ('REG-0009', 'X', 'closed')`),
    ).rejects.toThrow(/regions_status_valid/);
    await expect(
      exec(`insert into regions (id, name, row_version) values ('REG-0009', 'X', 0)`),
    ).rejects.toThrow(/regions_row_version_positive/);
    await expect(
      exec(`insert into regions (id, name, created_by) values ('REG-0009', 'X', 'USR-9999')`),
    ).rejects.toThrow(/regions_created_by_fk/);
    await expect(
      exec(`insert into regions (id, name) values ('REG-0009', 'NORTH')`),
    ).rejects.toThrow(/regions_name_active_unique/);
  });

  it('insert returns the DTO: active, row_version 1, ISO timestamps, the updater short name, no other key', async () => {
    const r = await uow.run((tx) => repo.findById(tx, ALL, 'REG-0001'));
    expect(r).toMatchObject({
      id: 'REG-0001',
      name: 'North',
      status: 'active',
      row_version: 1,
      updated_by_name: 'Test USR-0001',
    });
    expect(r!.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Object.keys(r!).sort()).toEqual(
      ['created_at', 'id', 'name', 'row_version', 'status', 'updated_at', 'updated_by_name'].sort(),
    );
  });

  it('pages by cursor in id order, filtered by status', async () => {
    const page = (status: 'active' | 'inactive' | 'all', after: string | null, limit: number) =>
      uow.run((tx) => repo.listPage(tx, ALL, { status, after, limit }));
    expect((await page('active', null, 1)).map((r) => r.id)).toEqual(['REG-0001']);
    expect((await page('active', 'REG-0001', 5)).map((r) => r.id)).toEqual(['REG-0002']);
    expect((await page('inactive', null, 5)).map((r) => r.id)).toEqual(['REG-0003']);
    expect(await page('all', null, 50)).toHaveLength(3);
  });

  it('refuses a narrower scope (fail closed)', async () => {
    await expect(
      uow.run((tx) => repo.findById(tx, { kind: 'own', userId: 'USR-0001' }, 'REG-0001')),
    ).rejects.toThrow(/only the all scope/);
  });

  it('a taken active name (any case) gives VALIDATION on name; an inactive name is free', async () => {
    await expect(
      uow.run((tx) => repo.insert(tx, { id: 'REG-0010', name: 'south' }, null)),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'SOUTH', null))).toBe(true);
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'South', 'REG-0002'))).toBe(false);
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'east', null))).toBe(false);
    await uow.run((tx) => repo.insert(tx, { id: 'REG-0010', name: 'EAST' }, null));
  });

  it('update bumps row_version by 1 and stamps updated_at in the same statement; stale gives CONFLICT', async () => {
    const out = await uow.run(async (tx) => {
      const r = await repo.update(tx, 'REG-0002', 1, { name: 'South Luzon' }, 'USR-0001');
      const t = await tx.$queryRawUnsafe<{ now: Date }[]>(`select now() as now`);
      return { r, now: t[0]!.now.toISOString() };
    });
    expect(out.r).toMatchObject({ name: 'South Luzon', row_version: 2 });
    expect(out.r.updated_at).toBe(out.now);
    await expect(
      uow.run((tx) => repo.update(tx, 'REG-0002', 1, { name: 'Stale' }, null)),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      uow.run((tx) => repo.update(tx, 'REG-0999', 1, { name: 'X' }, null)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      uow.run((tx) => repo.update(tx, 'REG-0002', 2, { created_by: 'USR-0001' }, null)),
    ).rejects.toThrow(/not an editable column/);
  });

  it('there is no delete method (delete is FS-24, Recycle bin)', () => {
    expect((repo as unknown as Record<string, unknown>).delete).toBeUndefined();
  });
});
