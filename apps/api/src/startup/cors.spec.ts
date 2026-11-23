import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { enableWebCors } from './cors.js';

const ALLOWED = 'https://tdms-staging.example.dev';

describe('CORS for WEB_ORIGIN only (FS-04)', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    enableWebCors(app, ALLOWED);
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('gives the allowed origin the CORS header, with the session cookie allowed (FS-14)', async () => {
    const res = await fetch(`${base}/health`, { headers: { Origin: ALLOWED } });
    expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('gives another origin no CORS header', async () => {
    for (const origin of [
      'https://other.example.dev',
      'http://localhost:5173',
      `${ALLOWED}.evil.example`,
    ]) {
      const res = await fetch(`${base}/health`, { headers: { Origin: origin } });
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('answers a preflight only for the allowed origin', async () => {
    const ok = await fetch(`${base}/health`, {
      method: 'OPTIONS',
      headers: { Origin: ALLOWED, 'Access-Control-Request-Method': 'GET' },
    });
    expect(ok.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    const other = await fetch(`${base}/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://other.example.dev', 'Access-Control-Request-Method': 'GET' },
    });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('keeps /health public with exactly {"status":"ok"}', async () => {
    const res = await fetch(`${base}/health`, { headers: { Origin: ALLOWED } });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"status":"ok"}');
  });
});
