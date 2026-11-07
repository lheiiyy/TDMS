import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import {
  FIXTURE_MIGRATIONS,
  setUpTestDatabase,
  type TestDatabase,
} from '../test-support/test-database.js';
import { DatabaseModule } from './database.module.js';
import { PrismaService } from './prisma.service.js';

describe('database (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase(FIXTURE_MIGRATIONS);
  });

  afterAll(async () => {
    await db.drop();
  });

  it('starts from the migrated schema: _meta lists the applied migrations', async () => {
    const rows = await db.prisma.$queryRaw<
      { version: string }[]
    >`select version from _meta order by version`;
    expect(rows.map((r) => r.version)).toEqual(['0001', '0002']);
  });

  it('keeps the raw SQL rules Prisma cannot express: sequence default, CHECK, append-only', async () => {
    const brand = await db.prisma.$queryRaw<
      { id: string }[]
    >`insert into brands (name) values ('Figaro') returning id`;
    expect(brand[0].id).toBe('BRD-0001');
    await expect(db.prisma.$executeRaw`insert into brands (name) values ('')`).rejects.toThrow();
    await db.prisma.$executeRaw`insert into audit_log (what) values ('created')`;
    await expect(db.prisma.$executeRaw`update audit_log set what = 'x'`).rejects.toThrow();
  });

  it('the Nest DatabaseModule injects the same service, pointed at the test database', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [DatabaseModule] })
      .overrideProvider(PrismaService)
      .useValue(new PrismaService(db.url))
      .compile();
    const prisma = moduleRef.get(PrismaService);
    const rows = await prisma.$queryRaw<{ n: number }[]>`select count(*)::int as n from brands`;
    expect(rows[0].n).toBe(1);
    await moduleRef.close();
  });
});
