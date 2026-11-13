import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { ReadinessRepository } from '../database/readiness.repository.js';
import { configureApp } from './configure-app.js';

async function start(
  check: () => Promise<void>,
): Promise<{ app: INestApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ReadinessRepository)
    .useValue({ check })
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  return { app, base: await app.getUrl() };
}

describe('GET /ready', () => {
  it('returns 200 and exactly {"status":"ready"} when the database answers', async () => {
    const { app, base } = await start(async () => undefined);
    const res = await fetch(`${base}/ready`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"status":"ready"}');
    await app.close();
  });

  it('returns 503 and exactly {"status":"not_ready"} with no detail when the query fails', async () => {
    const { app, base } = await start(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.5:5432 pw=hunter2');
    });
    const res = await fetch(`${base}/ready`);
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).toBe('{"status":"not_ready"}');
    expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.5|hunter2/);
    await app.close();
  });

  it('returns 503 when the query takes longer than the timeout', async () => {
    const { app, base } = await start(() => new Promise<void>(() => undefined));
    const res = await fetch(`${base}/ready`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: 'not_ready' });
    await app.close();
  }, 10000);
});
