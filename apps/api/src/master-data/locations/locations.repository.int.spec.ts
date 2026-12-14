import 'reflect-metadata';
import { scope as scopes } from '@tdms/shared';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { LocationsRepository } from './locations.repository.js';

// FS-29 T9: migration 0015_locations and LocationsRepository against a real PostgreSQL.
describe('migration 0015_locations and LocationsRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new LocationsRepository();
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const ins = (id: string, cols: string) =>
    exec(
      `insert into locations (id, location_type, name, brand_id, ${cols.split('|')[0]})
       values ('${id}', 'Store', ${cols.split('|')[1]})`,
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
    await exec(
      `insert into brands (id, code, name) values ('BRD-0001', 'AA', 'Brand A'), ('BRD-0002', 'BB', 'Brand B')`,
    );
    await exec(`insert into regions (id, name) values ('REG-0001', 'North')`);
    await uow.run((tx) =>
      repo.insert(
        tx,
        {
          id: 'LOC-0001',
          location_type: 'Store',
          name: 'Store One',
          brand_id: 'BRD-0001',
          region_id: 'REG-0001',
          date_opened: '2026-01-05',
          address: '1 Test Street',
        },
        'USR-0001',
      ),
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('the DTO has the location fields; dates come back as yyyy-mm-dd', async () => {
    const r = await uow.run((tx) => repo.findById(tx, scopes.SCOPE_ALL, 'LOC-0001'));
    expect(r).toMatchObject({
      name: 'Store One',
      brand_id: 'BRD-0001',
      region_id: 'REG-0001',
      date_opened: '2026-01-05',
      date_closed: null,
      address: '1 Test Street',
      status: 'active',
      row_version: 1,
    });
    const page = await uow.run((tx) =>
      repo.listPage(tx, scopes.SCOPE_ALL, { status: 'all', after: null, limit: 10 }),
    );
    expect(page[0]!.date_opened).toBe('2026-01-05');
  });

  it('table rules: closing before opening, bad formats, unknown brand or region and the id are refused', async () => {
    await expect(
      ins('LOC-0009', "date_opened, date_closed|'X', 'BRD-0001', '2026-05-01', '2026-04-01'"),
    ).rejects.toThrow(/locations_dates_order/);
    await expect(ins('LOC-0009', "ownership_type|'X', 'BRD-0001', '  '")).rejects.toThrow(
      /locations_ownership_type/,
    );
    await expect(
      ins('LOC-0009', "address|'X', 'BRD-0001', '" + 'a'.repeat(201) + "'"),
    ).rejects.toThrow(/locations_address_length/);
    await expect(ins('LOC-0009', "region_id|'X', 'BRD-0001', 'REG-0009'")).rejects.toThrow(
      /locations_region_fk/,
    );
    await expect(ins('LOC-0009', "status|'X', 'BRD-0009', 'active'")).rejects.toThrow(
      /locations_brand_fk/,
    );
    await expect(ins('LOC-9', "status|'X', 'BRD-0001', 'active'")).rejects.toThrow(
      /locations_id_format/,
    );
    await expect(
      exec(`insert into locations (id, location_type, name) values ('LOC-0009', 'Store', 'X')`),
    ).rejects.toThrow(/brand_id/);
  });

  it('the active name is unique inside a brand, without regard to case, and free in another brand', async () => {
    await expect(ins('LOC-0009', "status|'STORE ONE', 'BRD-0001', 'active'")).rejects.toThrow(
      /locations_name_active_unique/,
    );
    await expect(ins('LOC-0009', "status|'STORE ONE', 'BRD-0002', 'active'")).resolves.toBe(1);
    await exec(`update locations set status = 'inactive' where id = 'LOC-0009'`);
    const taken = (name: string, brand: string, except: string | null) =>
      uow.run((tx) => repo.activeNameTaken(tx, name, except, brand));
    expect(await taken('store one', 'BRD-0001', null)).toBe(true);
    expect(await taken('store one', 'BRD-0001', 'LOC-0001')).toBe(false);
    expect(await taken('store one', 'BRD-0002', null)).toBe(false);
    await expect(uow.run((tx) => repo.activeNameTaken(tx, 'x', null))).rejects.toThrow(
      /name group is required/,
    );
  });

  it('updates dates and region in one versioned statement; the reference checks see the links', async () => {
    const saved = await uow.run((tx) =>
      repo.update(
        tx,
        'LOC-0001',
        1,
        { date_closed: '2026-06-30', region_id: null, ownership_type: 'Franchise' },
        'USR-0001',
      ),
    );
    expect(saved).toMatchObject({
      date_closed: '2026-06-30',
      region_id: null,
      ownership_type: 'Franchise',
      row_version: 2,
    });
    expect(await uow.run((tx) => repo.brandReferenced(tx, 'BRD-0001'))).toBe(true);
    expect(await uow.run((tx) => repo.brandReferenced(tx, 'BRD-0003'))).toBe(false);
    expect(await uow.run((tx) => repo.regionReferenced(tx, 'REG-0001'))).toBe(false);
  });
});
