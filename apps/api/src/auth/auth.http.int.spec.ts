import 'reflect-metadata';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { configureApp } from '../observability/configure-app.js';
import { enableWebCors } from '../startup/cors.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { AuthModule } from './auth.module.js';
import { SessionOnlyEndpoint } from './auth-endpoint.js';
import { Argon2idHasher } from './password-hasher.js';

// Synthetic values only: no real name, ID or password.
const GOOD = 'Synthetic-pass-1';
const NEXT = 'Another-synth-2';
const WEB = 'https://web.example.test';
const T0 = new Date('2026-11-20T01:00:00Z');
const at = (seconds: number): Date => new Date(T0.getTime() + seconds * 1000);

/** A stub route behind the session gate, to prove the forced-change gate blocks "every other endpoint". */
@Controller('probe')
class GuardedProbeController {
  @Get('guarded')
  @SessionOnlyEndpoint()
  guarded(): { ok: boolean } {
    return { ok: true };
  }
}

interface Reply {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers;
}

describe('auth endpoints over HTTP (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;
  const clock = new FixedClock('2026-11-20');
  const hasher = new Argon2idHasher();
  const saved = { env: process.env.APP_ENV, web: process.env.WEB_ORIGIN };
  let seq = 0;

  const one = async <T>(sql: string, ...args: unknown[]): Promise<T> =>
    (await db.prisma.$queryRawUnsafe<T[]>(sql, ...args))[0]!;

  async function addUser(
    over: { status?: string; must?: boolean } = {},
  ): Promise<{ id: string; no: string }> {
    seq += 1;
    const id = `USR-${String(seq).padStart(4, '0')}`;
    const no = `91${String(seq).padStart(4, '0')}`;
    const hash = await hasher.hash(GOOD);
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash,
                         must_change_password, status)
      values (${id}, ${no}, ${'Synthetic ' + id}, 'officer', ${hash},
              ${over.must ?? false}, ${over.status ?? 'active'})`;
    return { id, no };
  }

  const setting = (key: string, value: string): Promise<number> =>
    db.prisma.$executeRaw`
      insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
      values (${'SET-90000' + key.slice(-1)}, ${key}, ${value}, 'integer', 'security', '2026-01-01', null)`;

  async function call(
    method: string,
    path: string,
    opts: { body?: unknown; cookie?: string; csrf?: boolean; origin?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (opts.csrf !== false && method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.origin) headers.origin = opts.origin;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  }

  const signIn = (no: string, password: string, extra = {}): Promise<Reply> =>
    call('POST', '/api/v1/auth/sign-in', { body: { hr_employee_no: no, password }, ...extra });

  /** The `tdms_session=<token>` pair from a sign-in reply, ready to send back as a Cookie header. */
  const cookieOf = (r: Reply): string => r.headers.get('set-cookie')!.split(';')[0]!;

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = WEB;
    db = await setUpTestDatabase();
    await setting('CFG-001', '30');
    await setting('CFG-002', '3');
    await setting('CFG-003', '10');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [GuardedProbeController],
    })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    enableWebCors(app, WEB);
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
  beforeEach(() => clock.at(T0));

  it('signs in: envelope, user block, no token in the body, cookie flags, only the hash is stored', async () => {
    const u = await addUser();
    const r = await signIn(u.no, GOOD);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    // FS-27a: the FS-14 keys are unchanged; capabilities, scope and flags are added (no acting_as without a delegation).
    expect(r.body.data).toMatchObject({
      user: {
        user_id: u.id,
        hr_employee_no: u.no,
        short_name: 'Synthetic ' + u.id,
        role_code: 'officer',
      },
      must_change_password: false,
      capabilities: expect.any(Array),
      flags: { execom_officer: false },
    });
    expect(r.body.data).not.toHaveProperty('acting_as');
    expect(r.body.meta).toMatchObject({ api_version: 1, server_date: '2026-11-20' });
    const cookie = r.headers.get('set-cookie')!;
    // APP_ENV=test: plain name, no Secure. The staging form is covered in session-cookie.spec.ts.
    expect(cookie).toMatch(/^tdms_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax$/);
    expect(cookie).not.toMatch(/Domain|Max-Age|Expires/i);
    const token = cookie.split(';')[0]!.split('=')[1]!;
    expect(JSON.stringify(r.body)).not.toContain(token);
    const s = await one<{ token_hash: Buffer }>(
      `select token_hash from sessions where user_id = $1`,
      u.id,
    );
    expect(s.token_hash).toHaveLength(32);
    expect(s.token_hash.toString('base64url')).not.toBe(token);
  });

  it('an unknown ID, a wrong password and a deactivated user get the same status, body and headers', async () => {
    const u = await addUser();
    const off = await addUser({ status: 'deactivated' });
    const replies = [
      await signIn('9999999', GOOD),
      await signIn(u.no, 'Wrong-pass-9'),
      await signIn(off.no, GOOD),
    ];
    const shape = (r: Reply): unknown => {
      const headers = Object.fromEntries(
        [...r.headers.entries()].filter(([k]) => !['date', 'etag', 'x-request-id'].includes(k)),
      );
      return { status: r.status, error: r.body.error, ok: r.body.ok, headers };
    };
    expect(replies[0]!.status).toBe(401);
    expect(replies[0]!.body.error.code).toBe('AUTH_FAILED');
    expect(shape(replies[1]!)).toEqual(shape(replies[0]!));
    expect(shape(replies[2]!)).toEqual(shape(replies[0]!));
    for (const r of replies) expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('the three failure cases take a comparable time (one argon2id verify each)', async () => {
    const off = await addUser({ status: 'deactivated' });
    const samples: Record<string, number[]> = { unknown: [], wrong: [], deactivated: [] };
    for (let i = 0; i < 8; i += 1) {
      const u = await addUser();
      const time = async (fn: () => Promise<Reply>): Promise<number> => {
        const t = process.hrtime.bigint();
        await fn();
        return Number(process.hrtime.bigint() - t) / 1e6;
      };
      samples.unknown!.push(await time(() => signIn('9999998', GOOD)));
      samples.wrong!.push(await time(() => signIn(u.no, 'Wrong-pass-9')));
      samples.deactivated!.push(await time(() => signIn(off.no, GOOD)));
    }
    const median = (xs: number[]): number =>
      [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const m = Object.values(samples).map(median);
    // Generous bounds, not a benchmark: an argon2id verify ran in each case, so none is near zero,
    // and no case is more than 3 times another.
    for (const x of m) expect(x).toBeGreaterThan(3);
    expect(Math.max(...m) / Math.min(...m)).toBeLessThan(3);
  });

  it('pauses an existing ID after CFG-002 failures: 429 AUTH_LOCKED with retry_after', async () => {
    const u = await addUser();
    for (let i = 0; i < 3; i += 1) expect((await signIn(u.no, 'Wrong-pass-9')).status).toBe(401);
    const r = await signIn(u.no, GOOD);
    expect(r.status).toBe(429);
    expect(r.body.error).toMatchObject({ code: 'AUTH_LOCKED', retry_after: 600 });
    expect(r.headers.get('set-cookie')).toBeNull();
    clock.at(at(601));
    expect((await signIn(u.no, GOOD)).status).toBe(200);
  });

  it('refuses a write without the CSRF header or from a foreign Origin, and changes nothing', async () => {
    const u = await addUser();
    expect((await signIn(u.no, GOOD, { csrf: false })).status).toBe(403);
    const foreign = await signIn(u.no, GOOD, { origin: 'https://evil.example.test' });
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe('FORBIDDEN');
    expect(
      (await one<{ n: number }>(`select count(*)::int as n from sessions where user_id = $1`, u.id))
        .n,
    ).toBe(0);
    const ok = await signIn(u.no, GOOD, { origin: WEB });
    expect(ok.status).toBe(200);
    const cookie = cookieOf(ok);
    const noHeader = await call('POST', '/api/v1/auth/change-password', {
      cookie,
      csrf: false,
      body: { current_password: GOOD, new_password: NEXT },
    });
    expect(noHeader.status).toBe(403);
    expect((await signIn(u.no, GOOD)).status).toBe(200);
  });

  it('CORS allows credentials and the CSRF header for WEB_ORIGIN only', async () => {
    const res = await fetch(`${base}/api/v1/auth/sign-in`, {
      method: 'OPTIONS',
      headers: {
        origin: WEB,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-tdms-csrf',
      },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe(WEB);
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    expect(res.headers.get('access-control-allow-headers')!.toLowerCase()).toContain('x-tdms-csrf');
  });

  it('me needs a session; with one it returns the user', async () => {
    const u = await addUser();
    const none = await call('GET', '/api/v1/auth/me');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('AUTH_REQUIRED');
    const bogus = await call('GET', '/api/v1/auth/me', { cookie: 'tdms_session=not-a-real-token' });
    expect(bogus.status).toBe(401);
    const cookie = cookieOf(await signIn(u.no, GOOD));
    const me = await call('GET', '/api/v1/auth/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.body.data.user.user_id).toBe(u.id);
  });

  it('idle timeout: valid at exactly CFG-001, expired one second later (row ended idle)', async () => {
    const a = await addUser();
    const b = await addUser();
    const ca = cookieOf(await signIn(a.no, GOOD));
    const cb = cookieOf(await signIn(b.no, GOOD));
    clock.at(at(30 * 60));
    expect((await call('GET', '/api/v1/auth/me', { cookie: ca })).status).toBe(200);
    clock.at(at(30 * 60 + 1));
    const late = await call('GET', '/api/v1/auth/me', { cookie: cb });
    expect(late.status).toBe(401);
    expect(late.body.error.code).toBe('SESSION_EXPIRED');
    const row = await one<{ ended_reason: string }>(
      `select ended_reason from sessions where user_id = $1`,
      b.id,
    );
    expect(row.ended_reason).toBe('idle');
  });

  it("a deactivated user's next request is refused at once", async () => {
    const u = await addUser();
    const cookie = cookieOf(await signIn(u.no, GOOD));
    expect((await call('GET', '/api/v1/auth/me', { cookie })).status).toBe(200);
    await db.prisma.$executeRaw`update users set status = 'deactivated' where id = ${u.id}`;
    const r = await call('GET', '/api/v1/auth/me', { cookie });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('sign-out ends the session, clears the cookie, and the token is refused afterwards', async () => {
    const u = await addUser();
    const cookie = cookieOf(await signIn(u.no, GOOD));
    const out = await call('POST', '/api/v1/auth/sign-out', { cookie });
    expect(out.status).toBe(200);
    expect(out.body.data).toEqual({ signed_out: true });
    expect(out.headers.get('set-cookie')).toMatch(
      /^tdms_session=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0/,
    );
    expect((await call('GET', '/api/v1/auth/me', { cookie })).status).toBe(401);
  });

  it('forced change: other routes are FORBIDDEN; me, change-password, sign-out work; then the gate opens', async () => {
    const u = await addUser({ must: true });
    const first = await signIn(u.no, GOOD);
    expect(first.body.data.must_change_password).toBe(true);
    const cookie = cookieOf(first);
    const other = cookieOf(await signIn(u.no, GOOD));
    const blocked = await call('GET', '/probe/guarded', { cookie });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
    expect((await call('GET', '/api/v1/auth/me', { cookie })).status).toBe(200);
    // The new password is checked by the rule and must differ from the current one.
    const same = await call('POST', '/api/v1/auth/change-password', {
      cookie,
      body: { current_password: GOOD, new_password: GOOD },
    });
    expect(same.status).toBe(400);
    expect(same.body.error.code).toBe('VALIDATION');
    const changed = await call('POST', '/api/v1/auth/change-password', {
      cookie,
      body: { current_password: GOOD, new_password: NEXT },
    });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toEqual({ changed: true, must_change_password: false });
    expect((await call('GET', '/probe/guarded', { cookie })).status).toBe(200);
    // The other session of this user ended; the old password no longer works.
    expect((await call('GET', '/api/v1/auth/me', { cookie: other })).status).toBe(401);
    expect((await signIn(u.no, GOOD)).status).toBe(401);
    expect((await signIn(u.no, NEXT)).status).toBe(200);
  });

  it('a wrong current password on change-password is AUTH_FAILED', async () => {
    const u = await addUser();
    const cookie = cookieOf(await signIn(u.no, GOOD));
    const r = await call('POST', '/api/v1/auth/change-password', {
      cookie,
      body: { current_password: 'Wrong-pass-9', new_password: NEXT },
    });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('AUTH_FAILED');
  });

  it('a body that is not valid gives VALIDATION and never echoes a value', async () => {
    const r1 = await call('POST', '/api/v1/auth/sign-in', { body: { hr_employee_no: 123 } });
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('VALIDATION');
    const paths = r1.body.error.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(['hr_employee_no', 'password']);
    const r2 = await call('POST', '/api/v1/auth/sign-in', {
      body: { hr_employee_no: '1', password: 'x', 'Planted-Name': 'Planted-Value-1' },
    });
    expect(r2.status).toBe(400);
    // AUTH-HARDENING: the offending key is named, its value is never echoed.
    expect(r2.body.error.fields).toEqual([
      { path: 'Planted-Name', code: 'UNKNOWN_FIELD', message: 'Unknown field.' },
    ]);
    expect(JSON.stringify(r2.body)).not.toContain('Planted-Value');
  });
});
