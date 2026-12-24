import 'reflect-metadata';
import { Controller, Post, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureBodyParsers } from './upload-body-limit.js';

@Controller('api/v1')
class EchoController {
  @Post('imports/:id/upload')
  upload(): { ok: true } {
    return { ok: true };
  }
  @Post('imports/:id/validate')
  validate(): { ok: true } {
    return { ok: true };
  }
  @Post('other')
  other(): { ok: true } {
    return { ok: true };
  }
}

// FS-32 L(a): the import upload route takes up to 2 MB; every other route keeps the 100 kb default.
describe('configureBodyParsers: the import upload limit', () => {
  let app: INestApplication;
  let base: string;
  const post = (path: string, kb: number): Promise<Response> =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ csv: 'x'.repeat(kb * 1000) }),
    });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureBodyParsers(app as NestExpressApplication);
    await app.listen(0);
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it('accepts 1 MB on the import upload route', async () => {
    expect((await post('/api/v1/imports/IMP-000001/upload', 1000)).status).toBe(201);
  });
  it('refuses more than 2 MB on the import upload route', async () => {
    expect((await post('/api/v1/imports/IMP-000001/upload', 2200)).status).toBe(413);
  });
  it('keeps 100 kb on the other import routes and on every other route', async () => {
    expect((await post('/api/v1/imports/IMP-000001/validate', 200)).status).toBe(413);
    expect((await post('/api/v1/other', 200)).status).toBe(413);
    expect((await post('/api/v1/other', 50)).status).toBe(201);
  });
});
