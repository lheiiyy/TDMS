import 'reflect-metadata';
import { Controller, Get, Logger, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module.js';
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

  @Post('echo')
  echo(): { ok: boolean } {
    new Logger('Probe').log({
      msg: 'handler',
      password: 'P@ssw0rd-seed',
      token: 'tok-seed',
      secret: 'sec-seed',
      cookie: 'sid=cookie-seed',
      authorization: 'Bearer auth-seed',
      firstName: 'Juan',
      lastName: 'Luna',
      mobile: '09171234567',
      birthDate: '1990-01-31',
      employee_no: 'EMP-000123',
    });
    return { ok: true };
  }
}

const SEEDS = [
  'P@ssw0rd-seed',
  'tok-seed',
  'sec-seed',
  'cookie-seed',
  'auth-seed',
  'Juan',
  'Luna',
  '09171234567',
  '1990-01-31',
  'EMP-000123',
];

describe('structured logs and request id (HTTP)', () => {
  let app: INestApplication;
  let base: string;
  let cap: ReturnType<typeof captureStdout>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    cap = captureStdout();
  });
  afterEach(() => {
    cap.stop();
  });

  it('returns a generated request id in the x-request-id header', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.headers.get('x-request-id')).toMatch(/^[A-Za-z0-9._-]{8,64}$/);
  });

  it('echoes a safe incoming id and replaces an unsafe one', async () => {
    const ok = await fetch(`${base}/health`, { headers: { 'x-request-id': 'client-id-0001' } });
    expect(ok.headers.get('x-request-id')).toBe('client-id-0001');
    const bad = await fetch(`${base}/health`, { headers: { 'x-request-id': 'bad id!' } });
    expect(bad.headers.get('x-request-id')).not.toBe('bad id!');
  });

  it('writes one JSON line per request, and every line of the request carries its id', async () => {
    await fetch(`${base}/probe/echo?token=query-seed`, {
      method: 'POST',
      headers: { 'x-request-id': 'trace-req-0002', 'x-tdms-csrf': '1' },
    });
    const mine = cap.lines().filter((l) => l.requestId === 'trace-req-0002');
    expect(mine.find((l) => l.msg === 'handler')).toBeDefined();
    const request = mine.find((l) => l.msg === 'request');
    expect(request).toMatchObject({ method: 'POST', path: '/probe/echo', status: 201 });
    expect(typeof request?.durationMs).toBe('number');
    for (const line of cap.lines()) {
      if (line.msg === 'handler' || line.msg === 'request') {
        expect(line.requestId).toBe('trace-req-0002');
      }
    }
  });

  it('never writes a password, token, secret, cookie, authorization header or personal field', async () => {
    await fetch(`${base}/probe/echo?token=query-seed`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer auth-seed',
        cookie: 'sid=cookie-seed',
        'x-request-id': 'trace-req-0003',
        'x-tdms-csrf': '1',
      },
      body: JSON.stringify({ password: 'P@ssw0rd-seed' }),
    });
    const raw = cap.raw();
    expect(raw).toContain('trace-req-0003');
    for (const seed of [...SEEDS, 'query-seed']) expect(raw).not.toContain(seed);
  });

  it('logs a failed request as a structured error with its request id and no message text', async () => {
    const res = await fetch(`${base}/probe/boom`, {
      headers: { 'x-request-id': 'trace-req-0004' },
    });
    expect(res.status).toBe(500);
    expect(res.headers.get('x-request-id')).toBe('trace-req-0004');
    const err = cap.lines().find((l) => l.level === 'error' && l.requestId === 'trace-req-0004');
    expect(err).toMatchObject({
      msg: 'request failed',
      status: 500,
      method: 'GET',
      path: '/probe/boom',
      errorClass: 'Error',
    });
    expect(cap.raw()).not.toContain('Juan Luna');
    expect(cap.raw()).not.toContain('09171234567');
  });

  it('logs a 404 as a warning with its request id and keeps the Nest response body', async () => {
    const res = await fetch(`${base}/nope`, { headers: { 'x-request-id': 'trace-req-0005' } });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ statusCode: 404 });
    const warn = cap.lines().find((l) => l.level === 'warn' && l.requestId === 'trace-req-0005');
    expect(warn).toMatchObject({ status: 404, errorClass: 'NotFoundException' });
  });
});
