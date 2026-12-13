import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { BrandsRepository } from './brands.repository.js';

// FS-28 T3: BrandsRepository against a real PostgreSQL (cursor paging, unique code and active name,
// versioned update, scope refusal).
describe('BrandsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new BrandsRepository();
  const ALL = scopes.SCOPE_ALL;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await uow.run(async (tx) => {
      const seed: [string, string, string, string | null][] = [
        ['BRD-0001', 'FIG', 'Figaro', '#AA0011'],
        ['BRD-0002', 'ANG', 'Angel', null],
        ['BRD-0003', 'TOM', 'Tom', null],
        ['BRD-0004', 'SAL', 'Sally', '#00FF00'],
        ['BRD-0005', 'BUD', 'Buddy', null],
      ];
      for (const [id, code, name, colour] of seed)
        await repo.insert(tx, { id, code, name, colour }, 'USR-0001');
    });
    await db.prisma.$executeRawUnsafe(
      `update brands set status = 'inactive' where id = 'BRD-0003'`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('insert returns the DTO: active, row_version 1, ISO timestamps, the updater short name', async () => {
    const b = await uow.run((tx) => repo.findById(tx, ALL, 'BRD-0001'));
    expect(b).toMatchObject({
      id: 'BRD-0001',
      code: 'FIG',
      name: 'Figaro',
      colour: '#AA0011',
      status: 'active',
      row_version: 1,
      updated_by_name: 'Test USR-0001',
    });
    expect(b!.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(b!.updated_at).toMatch(/Z$/);
    expect(Object.keys(b!).sort()).toEqual(
      [
        'code',
        'colour',
        'created_at',
        'id',
        'name',
        'row_version',
        'status',
        'updated_at',
        'updated_by_name',
      ].sort(),
    );
  });

  it('pages by cursor in id order, filtered by status', async () => {
    const page1 = await uow.run((tx) =>
      repo.listPage(tx, ALL, { status: 'active', after: null, limit: 2 }),
    );
    expect(page1.map((b) => b.id)).toEqual(['BRD-0001', 'BRD-0002']);
    const page2 = await uow.run((tx) =>
      repo.listPage(tx, ALL, { status: 'active', after: 'BRD-0002', limit: 2 }),
    );
    expect(page2.map((b) => b.id)).toEqual(['BRD-0004', 'BRD-0005']);
    const page3 = await uow.run((tx) =>
      repo.listPage(tx, ALL, { status: 'active', after: 'BRD-0005', limit: 2 }),
    );
    expect(page3).toEqual([]);
    const inactive = await uow.run((tx) =>
      repo.listPage(tx, ALL, { status: 'inactive', after: null, limit: 50 }),
    );
    expect(inactive.map((b) => b.id)).toEqual(['BRD-0003']);
    const all = await uow.run((tx) =>
      repo.listPage(tx, ALL, { status: 'all', after: null, limit: 50 }),
    );
    expect(all).toHaveLength(5);
  });

  it('refuses a narrower scope (fail closed) and an unknown scope', async () => {
    await expect(
      uow.run((tx) =>
        repo.listPage(
          tx,
          { kind: 'own', userId: 'USR-0001' },
          { status: 'all', after: null, limit: 5 },
        ),
      ),
    ).rejects.toThrow(/only the all scope/);
    await expect(
      uow.run((tx) => repo.findById(tx, { kind: 'stores', locationIds: [] }, 'BRD-0001')),
    ).rejects.toThrow(/only the all scope/);
    await expect(
      uow.run((tx) => repo.findById(tx, undefined as never, 'BRD-0001')),
    ).rejects.toThrow(/scope/);
  });

  it('findById gives null for an unknown id', async () => {
    expect(await uow.run((tx) => repo.findById(tx, ALL, 'BRD-0999'))).toBeNull();
  });

  it('a taken code (any case) or a taken active name gives VALIDATION on that field', async () => {
    await expect(
      uow.run((tx) =>
        repo.insert(tx, { id: 'BRD-0010', code: 'FIG', name: 'New', colour: null }, null),
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'code', code: 'VALUE' }] },
    });
    await expect(
      uow.run((tx) =>
        repo.insert(tx, { id: 'BRD-0010', code: 'NEW', name: 'Figaro', colour: null }, null),
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
    // FS-29 S9: a name that differs only in case is the same name
    await expect(
      uow.run((tx) =>
        repo.insert(tx, { id: 'BRD-0010', code: 'NEW', name: 'FIGARO', colour: null }, null),
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'fIgArO', null))).toBe(true);
    // the name of an inactive brand is free
    await uow.run((tx) =>
      repo.insert(tx, { id: 'BRD-0010', code: 'NEW', name: 'Tom', colour: null }, null),
    );
    expect(await uow.run((tx) => repo.codeTaken(tx, 'fig'))).toBe(true);
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'Figaro', null))).toBe(true);
    expect(await uow.run((tx) => repo.activeNameTaken(tx, 'Figaro', 'BRD-0001'))).toBe(false);
  });

  it('update bumps row_version by 1 and stamps updated_at; a stale version gives CONFLICT and changes nothing', async () => {
    const before = (await uow.run((tx) => repo.findById(tx, ALL, 'BRD-0002')))!;
    const saved = await uow.run((tx) =>
      repo.update(tx, 'BRD-0002', 1, { name: 'Angel Two', colour: '#123456' }, 'USR-0001'),
    );
    expect(saved).toMatchObject({ name: 'Angel Two', colour: '#123456', row_version: 2 });
    expect(saved.updated_at >= before.updated_at).toBe(true);
    // FS-29 S9: one UPDATE stamps updated_at with the transaction time of the change
    const stamped = await uow.run(async (tx) => {
      const r = await repo.update(tx, 'BRD-0002', 2, { colour: null }, 'USR-0001');
      const t = await tx.$queryRawUnsafe<{ now: Date }[]>(`select now() as now`);
      return { r, now: t[0]!.now.toISOString() };
    });
    expect(stamped.r.updated_at).toBe(stamped.now);
    expect(stamped.r.row_version).toBe(3);
    await expect(
      uow.run((tx) => repo.update(tx, 'BRD-0002', 1, { name: 'Stale' }, 'USR-0001')),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await uow.run((tx) => repo.findById(tx, ALL, 'BRD-0002')))!.name).toBe('Angel Two');
    await expect(
      uow.run((tx) => repo.update(tx, 'BRD-0999', 1, { name: 'X' }, null)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('an update to a name another active brand holds gives VALIDATION', async () => {
    await expect(
      uow.run((tx) => repo.update(tx, 'BRD-0004', 1, { name: 'Figaro' }, null)),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('there is no delete method (delete is FS-24, Recycle bin)', () => {
    expect((repo as unknown as Record<string, unknown>).delete).toBeUndefined();
    expect((repo as unknown as Record<string, unknown>).deleteAt).toBeUndefined();
  });
});
