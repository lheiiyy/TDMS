import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { ErrorLogWriter, type ErrorLogEntry } from '../database/error-log.writer.js';
import { recordsErrorLog } from './all-exceptions.filter.js';
import { configureApp } from './configure-app.js';
import { captureStdout } from '../test-support/capture-stdout.js';
import { Public } from '../authz/perm.decorator.js';

@Public()
@Controller('probe')
class ProbeController {
  @Get('boom')
  boom(): never {
    throw new Error('boom with Juan Luna 09171234567');
  }

  @Get('forbidden')
  forbidden(): never {
    throw new ForbiddenException();
  }

  @Get('unauthorized')
  unauthorized(): never {
    throw new UnauthorizedException();
  }

  @Get('conflict')
  conflict(): never {
    throw new ConflictException();
  }

  @Get('bad')
  bad(): never {
    throw new BadRequestException();
  }

  @Get('unprocessable')
  unprocessable(): never {
    throw new UnprocessableEntityException();
  }
}

async function start(write: (e: ErrorLogEntry) => Promise<void>): Promise<{
  app: INestApplication;
  base: string;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [ProbeController],
  })
    .overrideProvider(ErrorLogWriter)
    .useValue({ write })
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  return { app, base: await app.getUrl() };
}

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('all-exceptions filter writes error_log (unit, fake writer)', () => {
  let cap: ReturnType<typeof captureStdout>;
  beforeEach(() => {
    cap = captureStdout();
  });
  afterEach(() => {
    cap.stop();
  });

  it('hands the writer one entry with the same request id, the route without query string', async () => {
    const seen: ErrorLogEntry[] = [];
    const { app, base } = await start(async (e) => {
      seen.push(e);
    });
    const res = await fetch(`${base}/probe/boom?token=query-seed`, {
      headers: { 'x-request-id': 'trace-elog-0001' },
    });
    expect(res.status).toBe(500);
    await until(() => seen.length === 1);
    expect(seen[0]).toMatchObject({
      requestId: 'trace-elog-0001',
      method: 'GET',
      route: '/probe/boom',
      httpStatus: 500,
      code: 'SERVER',
      errorClass: 'Error',
      message: null,
    });
    expect(typeof seen[0]!.durationMs).toBe('number');
    expect(JSON.stringify(seen[0])).not.toMatch(/query-seed|Juan Luna|09171234567/);
    await app.close();
  });

  it('if the error_log write fails, the log line is still written and the response is unchanged', async () => {
    const { app, base } = await start(() => Promise.reject(new Error('db down pw=hunter2')));
    const res = await fetch(`${base}/probe/boom`, {
      headers: { 'x-request-id': 'trace-elog-0002' },
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
    expect(res.headers.get('x-request-id')).toBe('trace-elog-0002');
    await until(() => cap.lines().some((l) => l.msg === 'error_log write failed'));
    const mine = cap.lines().filter((l) => l.requestId === 'trace-elog-0002');
    expect(mine.find((l) => l.msg === 'request failed')).toMatchObject({
      level: 'error',
      status: 500,
      path: '/probe/boom',
    });
    expect(mine.find((l) => l.msg === 'error_log write failed')).toMatchObject({
      level: 'warn',
      errorClass: 'Error',
    });
    expect(cap.raw()).not.toContain('hunter2');
    await app.close();
  });

  it('a writer that throws synchronously does not change the response either', async () => {
    const { app, base } = await start(() => {
      throw new Error('sync failure');
    });
    const res = await fetch(`${base}/probe/forbidden`, {
      headers: { 'x-request-id': 'trace-elog-0003' },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ statusCode: 403 });
    await until(() =>
      cap
        .lines()
        .some((l) => l.msg === 'error_log write failed' && l.requestId === 'trace-elog-0003'),
    );
    await app.close();
  });

  it('a 404 gives no error_log row; the structured log line is still written', async () => {
    const seen: ErrorLogEntry[] = [];
    const { app, base } = await start(async (e) => {
      seen.push(e);
    });
    const res = await fetch(`${base}/nope`, { headers: { 'x-request-id': 'trace-elog-0404' } });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ statusCode: 404 });
    // A later 500 is recorded, so the 404 had its chance to be written first.
    await fetch(`${base}/probe/boom`, { headers: { 'x-request-id': 'trace-elog-0405' } });
    await until(() => seen.length === 1);
    expect(seen.map((e) => e.requestId)).toEqual(['trace-elog-0405']);
    expect(
      cap.lines().find((l) => l.msg === 'request failed' && l.requestId === 'trace-elog-0404'),
    ).toMatchObject({ level: 'warn', status: 404 });
    await app.close();
  });

  it('a 403 gives exactly one error_log row', async () => {
    const seen: ErrorLogEntry[] = [];
    const { app, base } = await start(async (e) => {
      seen.push(e);
    });
    const res = await fetch(`${base}/probe/forbidden`, {
      headers: { 'x-request-id': 'trace-elog-0403' },
    });
    expect(res.status).toBe(403);
    await until(() => seen.length === 1);
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      requestId: 'trace-elog-0403',
      route: '/probe/forbidden',
      httpStatus: 403,
      errorClass: 'ForbiddenException',
    });
    await app.close();
  });

  it('records 5xx, 401, 403 and 409 only; 400, 404 and 422 get no row', async () => {
    const seen: ErrorLogEntry[] = [];
    const { app, base } = await start(async (e) => {
      seen.push(e);
    });
    const paths = ['bad', 'unprocessable', 'missing', 'unauthorized', 'conflict', 'forbidden'];
    for (const p of paths) {
      await fetch(`${base}/probe/${p}`, { headers: { 'x-request-id': `trace-elog-${p}` } });
    }
    await fetch(`${base}/probe/boom`, { headers: { 'x-request-id': 'trace-elog-last' } });
    await until(() => seen.some((e) => e.requestId === 'trace-elog-last'));
    await new Promise((r) => setTimeout(r, 50));
    expect(seen.map((e) => e.httpStatus).sort()).toEqual([401, 403, 409, 500]);
    await app.close();
  });
});

describe('recordsErrorLog', () => {
  it('accepts 5xx, 401, 403 and 409; refuses 400, 404, 422 and other 4xx', () => {
    for (const s of [500, 502, 503, 401, 403, 409]) expect(recordsErrorLog(s)).toBe(true);
    for (const s of [400, 404, 405, 413, 422, 429]) expect(recordsErrorLog(s)).toBe(false);
  });
});
