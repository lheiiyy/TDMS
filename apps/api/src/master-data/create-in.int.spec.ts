import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { PrismaService } from '../database/prisma.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';
import { BrandsService } from './brands/brands.service.js';
import { LocationsService } from './locations/locations.service.js';
import { MasterDataModule } from './master-data.module.js';
import { PositionsService } from './positions/positions.service.js';
import { RegionsService } from './regions/regions.service.js';
import { StationsService } from './stations/stations.service.js';

// FS-32 S3: `createIn(tx, ...)` writes inside the caller's transaction, so a later failure takes the record, its
// audit row and its id with it, and a committed transaction keeps all three.
describe('createIn on the five master data services (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  let svc: {
    brands: BrandsService;
    regions: RegionsService;
    positions: PositionsService;
    stations: StationsService;
    locations: LocationsService;
  };
  const actor = { userId: 'USR-0001', hrEmployeeNo: '900001' };
  const n = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await insertTestUser(db.prisma);
    await db.prisma.$executeRawUnsafe(
      `insert into lookups (id, category, value, label) values ('LKP-0001', 'location_type', 'Dine-in', 'Dine-in')`,
    );
    const mod = await Test.createTestingModule({ imports: [MasterDataModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .compile();
    uow = new UnitOfWork(db.prisma);
    svc = {
      brands: mod.get(BrandsService),
      regions: mod.get(RegionsService),
      positions: mod.get(PositionsService),
      stations: mod.get(StationsService),
      locations: mod.get(LocationsService),
    };
  });
  afterAll(async () => {
    await db.drop();
  });

  const BOOM = new Error('Synthetic failure after the create.');

  it.each([
    ['brands', 'MASTER.BRAND.CREATED'],
    ['regions', 'MASTER.REGION.CREATED'],
    ['positions', 'MASTER.POSITION.CREATED'],
    ['stations', 'MASTER.STATION.CREATED'],
  ] as const)(
    '%s: keeps the record and its audit row on commit, drops both on rollback',
    async (table, action) => {
      const bodies = {
        brands: (c: string) => ({ code: `C${c}`, name: `Brand ${c}`, colour: null }),
        regions: (c: string) => ({ name: `Region ${c}` }),
        positions: (c: string) => ({
          name: `Position ${c}`,
          level: 'staff',
          requires_ho_techval: false,
        }),
        stations: (c: string) => ({ name: `Station ${c}`, certification_required: false }),
      };
      const s = svc[table] as unknown as {
        createIn: (
          tx: never,
          body: unknown,
          a: typeof actor,
        ) => Promise<{ id: string; row_version: number }>;
      };
      const kept = await uow.run((tx) => s.createIn(tx as never, bodies[table]('K'), actor));
      expect(kept).toMatchObject({ row_version: 1 });
      expect(await n(`${table} where id = '${kept.id}'`)).toBe(1);
      expect(await n(`audit_log where record_id = '${kept.id}' and action = '${action}'`)).toBe(1);

      let rolled = '';
      await expect(
        uow.run(async (tx) => {
          rolled = (await s.createIn(tx as never, bodies[table]('R'), actor)).id;
          throw BOOM;
        }),
      ).rejects.toBe(BOOM);
      expect(await n(`${table} where id = '${rolled}'`)).toBe(0);
      expect(await n(`audit_log where record_id = '${rolled}'`)).toBe(0);
    },
  );

  it('keeps the same input rules: a taken name is VALIDATION and nothing is written', async () => {
    await expect(
      uow.run((tx) => svc.regions.createIn(tx, { name: ' region k ' }, actor)),
    ).rejects.toBeInstanceOf(errors.AppError);
    await expect(
      uow.run((tx) => svc.brands.createIn(tx, { code: 'CK', name: 'Other', colour: null }, actor)),
    ).rejects.toBeInstanceOf(errors.AppError);
  });

  it('locations: keeps the record and its audit row on commit, drops both on rollback', async () => {
    const brand = (await svc.brands.list({})).items[0]!;
    const body = (name: string) => ({
      location_type: 'Dine-in',
      name,
      brand_id: brand.id,
      region_id: null,
    });
    const kept = await uow.run((tx) => svc.locations.createIn(tx, body('Store K'), actor));
    expect(await n(`locations where id = '${kept.id}'`)).toBe(1);
    expect(
      await n(`audit_log where record_id = '${kept.id}' and action = 'LOCATION.CREATED'`),
    ).toBe(1);
    let rolled = '';
    await expect(
      uow.run(async (tx) => {
        rolled = (await svc.locations.createIn(tx, body('Store R'), actor)).id;
        throw BOOM;
      }),
    ).rejects.toBe(BOOM);
    expect(await n(`locations where id = '${rolled}'`)).toBe(0);
    expect(await n(`audit_log where record_id = '${rolled}'`)).toBe(0);
  });
});
