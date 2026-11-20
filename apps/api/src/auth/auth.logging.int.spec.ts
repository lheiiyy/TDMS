import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { Argon2idHasher } from './password-hasher.js';

// Planted values: synthetic, unique, easy to find. None is a real password or token.
const PASSWORD = 'Planted-Password-Zq81';
const NEW_PASSWORD = 'Planted-NewPass-Rt42';
const WRONG = 'Planted-Wrong-Kv93';
const BAD_TOKEN = 'Planted-Token-Xw55';
const WEB = 'https://web.example.test';

/** Everything written to stdout and stderr while the test runs. */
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

// FS-14 acceptance: no password, hash or token in any log, error_log row, audit row, error message or response.
describe('no secret reaches a log, error_log, audit_log or a response (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    const hash = await new Argon2idHasher().hash(PASSWORD);
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash)
      values ('USR-0001', '920001', 'Synthetic logging user', 'officer', ${hash})`;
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
      .useValue(new FixedClock('2026-11-20'))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
    if (saved.env === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = saved.env;
    if (saved.web === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = saved.web;
  });

  it('a full session with planted secrets leaves none of them anywhere', async () => {
    const cap = captureAll();
    const seen: string[] = [];
    let token = '';
    const call = async (
      method: string,
      path: string,
      body?: unknown,
      cookie?: string,
    ): Promise<void> => {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'x-tdms-csrf': '1',
      };
      if (cookie) headers.cookie = cookie;
      const res = await fetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      // Response bodies and every header except the sign-in Set-Cookie (it carries the token by design).
      seen.push(await res.text());
      for (const [k, v] of res.headers.entries()) if (k !== 'set-cookie') seen.push(`${k}: ${v}`);
      const set = res.headers.get('set-cookie');
      if (set && path.endsWith('sign-in')) token = set.split(';')[0]!.split('=')[1]!;
    };

    try {
      const SIGN_IN = '/api/v1/auth/sign-in';
      await call('POST', SIGN_IN, { hr_employee_no: '920001', password: WRONG });
      await call('POST', SIGN_IN, { hr_employee_no: '999999', password: WRONG });
      await call('POST', SIGN_IN, { hr_employee_no: '920001', password: 7, extra: PASSWORD });
      await call('POST', SIGN_IN, { hr_employee_no: '920001', password: PASSWORD });
      const cookie = `tdms_session=${token}`;
      await call('GET', '/api/v1/auth/me', undefined, cookie);
      await call('GET', '/api/v1/auth/me', undefined, `tdms_session=${BAD_TOKEN}`);
      await call(
        'POST',
        '/api/v1/auth/change-password',
        {
          current_password: WRONG,
          new_password: NEW_PASSWORD,
        },
        cookie,
      );
      await call(
        'POST',
        '/api/v1/auth/change-password',
        {
          current_password: PASSWORD,
          new_password: NEW_PASSWORD,
        },
        cookie,
      );
      await call('POST', '/api/v1/auth/sign-out', undefined, cookie);
      await call('GET', '/api/v1/auth/me', undefined, cookie);
      // Let the asynchronous error_log writes finish.
      await new Promise((r) => setTimeout(r, 500));
    } finally {
      cap.stop();
    }

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = (
      await db.prisma.$queryRaw<{ password_hash: string }[]>`select password_hash from users`
    )[0]!.password_hash;
    const rows = async (table: string): Promise<string> =>
      JSON.stringify(
        await db.prisma.$queryRawUnsafe<unknown[]>(`select t.*::text from ${table} t`),
      );
    const places: Record<string, string> = {
      logs: cap.text(),
      responses: seen.join('\n'),
      error_log: await rows('error_log'),
      audit_log: await rows('audit_log'),
    };
    // The test saw real traffic: error_log and audit_log hold rows, and the logs hold request lines.
    expect(places.error_log!.length).toBeGreaterThan(50);
    expect(places.audit_log!).toContain('AUTH.SIGNIN');
    expect(places.logs!).toContain('request failed');
    for (const [where, text] of Object.entries(places)) {
      for (const secret of [PASSWORD, NEW_PASSWORD, WRONG, BAD_TOKEN, token, hash])
        expect({ where, leaked: text.includes(secret) }).toEqual({ where, leaked: false });
    }
  });
});
