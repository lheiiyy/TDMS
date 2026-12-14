import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { JobWorkerService } from '../jobs/job-worker.service.js';
import { FakeMail } from '../mail/fake.mail.js';
import { MAIL_CONFIG } from '../mail/mail.config.js';
import { Mail } from '../mail/mail.port.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { enableWebCors } from '../startup/cors.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { Argon2idHasher } from './password-hasher.js';

// FS-17 PR 1, task 5: the two public reset routes over HTTP, with FakeMail (nothing is sent).
// Planted values: synthetic, unique, easy to find. None is a real password, token or address.
const PASSWORD = 'Planted-Password-Rq19';
const NEW_PASSWORD = 'Planted-NewPass-Lm47';
const WEB = 'https://web.example.test';
const T0 = new Date('2026-12-14T01:00:00Z');

interface Reply {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
  text: string;
}

/** Everything written to stdout and stderr while it runs. */
function captureAll(): { text: () => string; stop: () => void } {
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  let buffer = '';
  const grab = ((chunk: string | Uint8Array): boolean => {
    buffer += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  process.stdout.write = grab;
  process.stderr.write = grab;
  return {
    text: () => buffer,
    stop: () => {
      process.stdout.write = out;
      process.stderr.write = err;
    },
  };
}

describe('password reset over HTTP (integration, real PostgreSQL; FS-17)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  let worker: JobWorkerService;
  const clock = new FixedClock('2026-12-14');
  const mail = new FakeMail();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  let minute = 0;
  let seq = 0;

  async function addUser(): Promise<{ id: string; no: string; email: string }> {
    seq += 1;
    const id = `USR-${String(seq).padStart(4, '0')}`;
    const no = `95${String(seq).padStart(4, '0')}`;
    const email = `planted.user${String(seq)}@example.test`;
    const hash = await new Argon2idHasher().hash(PASSWORD);
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, email)
      values (${id}, ${no}, ${'Synthetic ' + id}, 'officer', ${hash}, ${email})`;
    return { id, no, email };
  }

  async function call(path: string, body: unknown, csrf = true): Promise<Reply> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (csrf) headers['x-tdms-csrf'] = '1';
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, headers: res.headers, text };
  }
  const request = (identifier: unknown) =>
    call('/api/v1/auth/password-reset/request', { identifier });
  const complete = (token: unknown, new_password: unknown) =>
    call('/api/v1/auth/password-reset/complete', { token, new_password });

  /** Runs the queued mail jobs; the raw token of the newest message to `to`. */
  async function tokenFor(to: string): Promise<string> {
    while (await worker.runOnce());
    const msg = [...mail.sent].reverse().find((m) => m.to === to)!;
    return /#token=([A-Za-z0-9_-]{43})/.exec(msg.text)![1]!;
  }

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    for (const [i, key, value] of [
      [1, 'CFG-001', '30'],
      [2, 'CFG-002', '3'],
      [3, 'CFG-003', '10'],
    ] as const)
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + i}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(Clock)
      .useValue(clock)
      .overrideProvider(Mail)
      .useValue(mail)
      .overrideProvider(MAIL_CONFIG)
      .useValue({
        provider: 'fake',
        sendEnabled: false,
        fromAddress: null,
        fromName: null,
        appBaseUrl: WEB,
        smtp: null,
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    enableWebCors(app, WEB);
    await app.listen(0);
    base = await app.getUrl();
    worker = app.get(JobWorkerService);
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });
  beforeEach(() => {
    // A fresh minute for every test, so the per-address window starts empty.
    minute += 2;
    clock.at(new Date(T0.getTime() + minute * 60_000));
  });

  it('a known and an unknown identifier get the same status and the same body', async () => {
    const u = await addUser();
    const replies = [
      await request(u.no),
      await request(u.email),
      await request('99999999'),
      await request('nobody@example.test'),
      await request('not valid'),
    ];
    for (const r of replies) {
      expect(r.status).toBe(200);
      expect(r.body.ok).toBe(true);
      expect(r.body.data).toEqual({});
      expect(Object.keys(r.body).sort()).toEqual(['data', 'meta', 'ok']);
    }
  });

  it('the CSRF header is required, and a body field other than identifier is refused', async () => {
    const noCsrf = await call('/api/v1/auth/password-reset/request', { identifier: '1' }, false);
    expect(noCsrf.status).toBe(403);
    const extra = await call('/api/v1/auth/password-reset/request', { identifier: '1', x: 1 });
    expect(extra.status).toBe(400);
    expect(extra.body.error.code).toBe('VALIDATION');
    const missing = await call('/api/v1/auth/password-reset/complete', { token: 'x' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields).toEqual([
      { path: 'new_password', code: 'REQUIRED', message: 'Required.' },
    ]);
  });

  it('end to end: request, mail, complete; the reset does not sign in; the new password does', async () => {
    const u = await addUser();
    expect((await request(u.no)).status).toBe(200);
    const token = await tokenFor(u.email);
    const done = await complete(token, NEW_PASSWORD);
    expect(done.status).toBe(200);
    expect(done.body.data).toEqual({});
    expect(done.headers.get('set-cookie')).toBeNull();
    const again = await complete(token, 'Another-synth-55');
    expect(again.status).toBe(400);
    expect(again.body.error.fields).toEqual([
      {
        path: 'token',
        code: 'INVALID_OR_EXPIRED',
        message: 'The reset link is not valid or has expired.',
      },
    ]);
    const old = await call('/api/v1/auth/sign-in', { hr_employee_no: u.no, password: PASSWORD });
    expect(old.status).toBe(401);
    const signed = await call('/api/v1/auth/sign-in', {
      hr_employee_no: u.no,
      password: NEW_PASSWORD,
    });
    expect(signed.status).toBe(200);
  });

  it('the 11th call in a minute from one address is AUTH_LOCKED 429 with retry_after and Retry-After', async () => {
    for (let i = 0; i < 10; i += 1) expect((await request('99999999')).status).toBe(200);
    const refused = await complete('A'.repeat(43), NEW_PASSWORD);
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('AUTH_LOCKED');
    expect(refused.body.error.retry_after).toBe(60);
    expect(refused.headers.get('retry-after')).toBe('60');
    clock.at(new Date(clock.now().getTime() + 60_000));
    expect((await request('99999999')).status).toBe(200);
  });

  it('no token, password or address in any log line, error body, audit_log, email_log or error_log', async () => {
    const u = await addUser();
    const cap = captureAll();
    let token = '';
    let bodies = '';
    try {
      bodies += (await request(u.email)).text;
      token = await tokenFor(u.email);
      bodies += (await complete(token, 'weak')).text;
      bodies += (await complete(token, NEW_PASSWORD)).text;
      bodies += (await complete(token, NEW_PASSWORD)).text;
      bodies += (await complete(`${token.slice(0, 42)}x`, NEW_PASSWORD)).text;
    } finally {
      cap.stop();
    }
    const rows = await db.prisma.$queryRawUnsafe<{ t: string }[]>(
      `select (select coalesce(json_agg(a), '[]') from audit_log a)::text ||
              (select coalesce(json_agg(e), '[]') from email_log e)::text ||
              (select coalesce(json_agg(r), '[]') from error_log r)::text ||
              (select coalesce(json_agg(j.last_error), '[]') from jobs j)::text as t`,
    );
    const everything = cap.text() + bodies + rows[0]!.t;
    expect(token).toHaveLength(43);
    for (const planted of [token, NEW_PASSWORD, PASSWORD, u.email])
      expect(everything).not.toContain(planted);
  });
});
