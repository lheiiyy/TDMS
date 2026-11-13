import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { configureApp } from '../observability/configure-app.js';
import { PrismaService } from './prisma.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';

async function start(prisma: PrismaService): Promise<{ app: INestApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(prisma)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  return { app, base: await app.getUrl() };
}

describe('GET /ready (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('returns 200 {"status":"ready"} when the database is up', async () => {
    const { app, base } = await start(db.prisma);
    const res = await fetch(`${base}/ready`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ready' });
    await app.close();
  });

  it('returns 503 {"status":"not_ready"} when pointed at a closed port', async () => {
    const { app, base } = await start(new PrismaService('postgresql://u:p@127.0.0.1:1/none'));
    const res = await fetch(`${base}/ready`);
    expect(res.status).toBe(503);
    expect(await res.text()).toBe('{"status":"not_ready"}');
    await app.close();
  }, 15000);
});
