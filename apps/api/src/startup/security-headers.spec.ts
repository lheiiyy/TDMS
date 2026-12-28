import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../app.module.js';
import { enableSecurityHeaders } from './security-headers.js';
import { configureBodyParsers } from './upload-body-limit.js';

async function start(appEnv: string): Promise<{ app: INestApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  // Same order as main.ts: no Nest body parser, headers first, then the body parsers.
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  enableSecurityHeaders(app, appEnv);
  configureBodyParsers(app);
  await app.listen(0);
  return { app, base: await app.getUrl() };
}

describe('security response headers (FS-40-GAPS, B5)', () => {
  describe('staging', () => {
    let app: INestApplication;
    let base: string;
    beforeAll(async () => {
      ({ app, base } = await start('staging'));
    });
    afterAll(async () => {
      await app.close();
    });

    it('sets nosniff, frame protection, referrer policy and a JSON-API CSP', async () => {
      const res = await fetch(`${base}/health`);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
    });

    it('keeps X-Powered-By off', async () => {
      const res = await fetch(`${base}/health`);
      expect(res.headers.get('x-powered-by')).toBeNull();
    });

    it('sends HSTS only on a secure request', async () => {
      const plain = await fetch(`${base}/health`);
      expect(plain.headers.get('strict-transport-security')).toBeNull();
      const secure = await fetch(`${base}/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
      expect(secure.headers.get('strict-transport-security')).toBe(
        'max-age=31536000; includeSubDomains',
      );
    });

    it('keeps the headers on a 400 from a malformed JSON body', async () => {
      const res = await fetch(`${base}/api/v1/auth/sign-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"broken":',
      });
      expect(res.status).toBe(400);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers.get('x-powered-by')).toBeNull();
    });

    it('does not change the /health body', async () => {
      const res = await fetch(`${base}/health`);
      expect(await res.text()).toBe('{"status":"ok"}');
    });
  });

  for (const appEnv of ['development', 'test']) {
    describe(appEnv, () => {
      let app: INestApplication;
      let base: string;
      beforeAll(async () => {
        ({ app, base } = await start(appEnv));
      });
      afterAll(async () => {
        await app.close();
      });

      it('never sends HSTS, even on a secure request, but keeps the other headers', async () => {
        const res = await fetch(`${base}/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
        expect(res.headers.get('strict-transport-security')).toBeNull();
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      });
    });
  }
});
