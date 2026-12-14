import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { PositionsRepository } from './positions.repository.js';

// FS-29 T3: migration 0012_positions and PositionsRepository against a real PostgreSQL.
describe('migration 0012_positions and PositionsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new PositionsRepository();
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await uow.run((tx) =>
      repo.insert(
        tx,
        { id: 'POS-0001', name: 'Cook', level: 'staff', requires_ho_techval: false },
        'USR-0001',
      ),
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('table rules: id format, level staff or manager, requires_ho_techval not null with no default, name rules', async () => {
    const ins = (cols: string, vals: string) =>
      exec(`insert into positions (id, ${cols}) values ('POS-0009', ${vals})`);
    await expect(
      exec(
        `insert into positions (id, name, level, requires_ho_techval) values ('POS-9', 'X', 'staff', false)`,
      ),
    ).rejects.toThrow(/positions_id_format/);
    await expect(ins('name, level, requires_ho_techval', `'X', 'chef', false`)).rejects.toThrow(
      /positions_level_valid/,
    );
    await expect(ins('name, level', `'X', 'staff'`)).rejects.toThrow(/requires_ho_techval/);
    await expect(ins('name, requires_ho_techval', `'X', true`)).rejects.toThrow(/level/);
    await expect(ins('name, level, requires_ho_techval', `'  ', 'staff', true`)).rejects.toThrow(
      /positions_name_not_blank/,
    );
    await expect(
      ins('name, level, requires_ho_techval', `'COOK', 'manager', true`),
    ).rejects.toThrow(/positions_name_active_unique/);
    const def = await db.prisma.$queryRawUnsafe<{ column_default: string | null }[]>(
      `select column_default from information_schema.columns
       where table_name = 'positions' and column_name = 'requires_ho_techval'`,
    );
    expect(def).toEqual([{ column_default: null }]);
  });

  it('returns the DTO with the position fields only', async () => {
    const r = await uow.run((tx) => repo.findById(tx, scopes.SCOPE_ALL, 'POS-0001'));
    expect(r).toMatchObject({ name: 'Cook', level: 'staff', requires_ho_techval: false });
    expect(Object.keys(r!).sort()).toEqual(
      [
        'created_at',
        'id',
        'level',
        'name',
        'requires_ho_techval',
        'row_version',
        'status',
        'updated_at',
        'updated_by_name',
      ].sort(),
    );
  });

  it('updates the position fields with a version bump; a taken name (any case) gives VALIDATION', async () => {
    const saved = await uow.run((tx) =>
      repo.update(tx, 'POS-0001', 1, { level: 'manager', requires_ho_techval: true }, 'USR-0001'),
    );
    expect(saved).toMatchObject({ level: 'manager', requires_ho_techval: true, row_version: 2 });
    await expect(
      uow.run((tx) =>
        repo.insert(
          tx,
          { id: 'POS-0002', name: 'cook', level: 'staff', requires_ho_techval: false },
          null,
        ),
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });
});
