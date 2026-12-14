import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { StationsRepository } from './stations.repository.js';

// FS-29 T4: migration 0013_stations and StationsRepository against a real PostgreSQL.
describe('migration 0013_stations and StationsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new StationsRepository();
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const ins = (vals: string) =>
    exec(
      `insert into stations (id, name, certification_required, validity_months) values ('STN-0009', ${vals})`,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await uow.run((tx) =>
      repo.insert(
        tx,
        { id: 'STN-0001', name: 'Grill', certification_required: true, validity_months: 12 },
        'USR-0001',
      ),
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('table rules: validity_months 1 to 120, set only with a certificate; certification_required has no default', async () => {
    for (const bad of [0, 121])
      await expect(ins(`'X', true, ${bad}`)).rejects.toThrow(/stations_validity_months_range/);
    await expect(ins(`'X', true, null`)).rejects.toThrow(/stations_validity_months_rule/);
    await expect(ins(`'X', false, 6`)).rejects.toThrow(/stations_validity_months_rule/);
    await expect(exec(`insert into stations (id, name) values ('STN-0009', 'X')`)).rejects.toThrow(
      /certification_required/,
    );
    await expect(ins(`'GRILL', false, null`)).rejects.toThrow(/stations_name_active_unique/);
    await expect(ins(`'X', true, 120`)).resolves.toBe(1);
    await expect(
      exec(
        `insert into stations (id, name, certification_required) values ('STN-0010', 'Bar', false)`,
      ),
    ).resolves.toBe(1);
  });

  it('returns the DTO with the station fields; updates both fields in one versioned statement', async () => {
    const r = await uow.run((tx) => repo.findById(tx, scopes.SCOPE_ALL, 'STN-0001'));
    expect(r).toMatchObject({ name: 'Grill', certification_required: true, validity_months: 12 });
    const saved = await uow.run((tx) =>
      repo.update(
        tx,
        'STN-0001',
        1,
        { certification_required: false, validity_months: null },
        'USR-0001',
      ),
    );
    expect(saved).toMatchObject({
      certification_required: false,
      validity_months: null,
      row_version: 2,
    });
  });
});
