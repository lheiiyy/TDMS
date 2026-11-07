import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { isHealthResponse } from '@tdms/shared';
import { AppModule } from './app.module.js';

describe('GET /health', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 and exactly { status: "ok" }', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toEqual({ status: 'ok' });
    expect(isHealthResponse(body)).toBe(true);
  });

  it('returns the bare body with no version, commit or database details', async () => {
    const res = await fetch(`${base}/health`);
    expect(await res.text()).toBe('{"status":"ok"}');
  });
});
