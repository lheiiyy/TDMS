import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { ProgramsRepository } from './programs.repository.js';

// FS-29 T5: migration 0014_programs (table training_programs, ENT-019) and ProgramsRepository against a
// real PostgreSQL.
describe('migration 0014_programs and ProgramsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new ProgramsRepository();
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const ins = (vals: string) =>
    exec(
      `insert into training_programs (id, name, training_type, duration_days, has_post_test)
       values ('PRG-0009', ${vals})`,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await uow.run((tx) =>
      repo.insert(
        tx,
        {
          id: 'PRG-0001',
          name: 'Barista',
          training_type: 'onboarding',
          duration_days: 5,
          has_post_test: true,
        },
        'USR-0001',
      ),
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('table rules: duration_days 1 to 3650, training_type not blank, has_post_test not null with no default', async () => {
    for (const d of [0, 3651])
      await expect(ins(`'X', 'onboarding', ${d}, true`)).rejects.toThrow(
        /training_programs_duration_days_range/,
      );
    await expect(ins(`'X', ' ', 5, true`)).rejects.toThrow(
      /training_programs_training_type_not_blank/,
    );
    await expect(ins(`'X', 'onboarding', 5, null`)).rejects.toThrow(/has_post_test/);
    await expect(ins(`'BARISTA', 'onboarding', 5, true`)).rejects.toThrow(
      /training_programs_name_active_unique/,
    );
    await expect(
      exec(
        `insert into training_programs (id, name, training_type, duration_days, has_post_test)
         values ('PRG-12345', 'Y', 'onboarding', 5, true)`,
      ),
    ).rejects.toThrow(/training_programs_id_format/);
    await expect(ins(`'X', 'onboarding', 3650, false`)).resolves.toBe(1);
  });

  it('returns the DTO with the program fields; versioned update', async () => {
    const r = await uow.run((tx) => repo.findById(tx, scopes.SCOPE_ALL, 'PRG-0001'));
    expect(r).toMatchObject({
      name: 'Barista',
      training_type: 'onboarding',
      duration_days: 5,
      has_post_test: true,
    });
    const saved = await uow.run((tx) =>
      repo.update(tx, 'PRG-0001', 1, { duration_days: 7 }, 'USR-0001'),
    );
    expect(saved).toMatchObject({ duration_days: 7, row_version: 2 });
  });
});
