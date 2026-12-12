import 'reflect-metadata';
import { Controller, ForbiddenException, Get, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { configureApp } from './configure-app.js';
import { Public } from '../authz/perm.decorator.js';

const SEEDS = ['P@ssw0rd-seed', 'tok-seed', '09171234567', 'query-seed', 'Juan Luna'];

@Public()
@Controller('probe')
class ProbeController {
  @Post('invalid')
  invalid(): never {
    throw errors.validation(
      { password: 'P@ssw0rd-seed', token: 'tok-seed', mobile: '09171234567' },
      'Invalid sign-up.',
    );
  }

  @Get('boom')
  boom(): never {
    throw new Error('value (09171234567) for Juan Luna');
  }

  @Get('long')
  long(): never {
    throw errors.make('CONFLICT', 'c'.repeat(900));
  }

  @Get('forbidden')
  forbidden(): never {
    throw new ForbiddenException();
  }
}

interface ErrorRow {
  request_id: string;
  environment: string;
  method: string;
  route: string;
  http_status: number;
  code: string | null;
  error_class: string;
  message: string | null;
  stack: string | null;
  duration_ms: number | null;
  payload: unknown;
  row_text: string;
}

describe('error_log (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let app: INestApplication;
  let base: string;

  async function rowFor(requestId: string): Promise<ErrorRow> {
    const end = Date.now() + 5000;
    for (;;) {
      const rows = await db.prisma.$queryRaw<ErrorRow[]>`
        select e.*, row_to_json(e)::text as row_text from error_log e where request_id = ${requestId}`;
      if (rows.length > 1) throw new Error(`expected one row, got ${rows.length}`);
      if (rows.length === 1) return rows[0]!;
      if (Date.now() > end) throw new Error(`no error_log row for ${requestId}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  beforeAll(async () => {
    db = await setUpTestDatabase();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('a failing request writes one error_log row with the same request id', async () => {
    const res = await fetch(`${base}/probe/boom`, {
      headers: { 'x-request-id': 'trace-int-0001' },
    });
    expect(res.status).toBe(500);
    expect(res.headers.get('x-request-id')).toBe('trace-int-0001');
    const row = await rowFor('trace-int-0001');
    expect(row).toMatchObject({
      request_id: 'trace-int-0001',
      method: 'GET',
      route: '/probe/boom',
      http_status: 500,
      code: 'SERVER',
      error_class: 'Error',
      message: null,
      payload: null,
    });
    expect(row.environment).not.toBe('');
    expect(row.duration_ms).toBeGreaterThanOrEqual(0);
    expect(row.stack!.split('\n').every((l) => l.startsWith('at '))).toBe(true);
    expect(row.row_text).not.toContain('Juan Luna');
    expect(row.row_text).not.toContain('09171234567');
  });

  it('privacy: a seeded password, token and mobile field never reach error_log', async () => {
    const res = await fetch(`${base}/probe/invalid?token=query-seed&mobile=09171234567`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer tok-seed',
        'x-request-id': 'trace-int-0002',
        'x-tdms-csrf': '1',
      },
      body: JSON.stringify({ password: 'P@ssw0rd-seed', token: 'tok-seed', mobile: '09171234567' }),
    });
    expect(res.status).toBe(400); // FS-14: a VALIDATION AppError answers 400 with the failure envelope
    // FS-14: a 400 is not an error_log status (FS-08: 5xx, 401, 403, 409 only), so no row is written
    // for it. The payload shaping of a VALIDATION error is covered by error-log-entry.spec.ts.
    await new Promise((r) => setTimeout(r, 200));
    const rows = await db.prisma.$queryRaw<{ n: number; text: string }[]>`
      select count(*)::int as n, coalesce(string_agg(row_to_json(e)::text, ' '), '') as text
      from error_log e where request_id = 'trace-int-0002'`;
    expect(rows[0]!.n).toBe(0);
    const all = await db.prisma.$queryRaw<{ text: string }[]>`
      select coalesce(string_agg(row_to_json(e)::text, ' '), '') as text from error_log e`;
    for (const seed of SEEDS) expect(all[0]!.text).not.toContain(seed);
  });

  it('cuts an AppError message to 500 characters', async () => {
    await fetch(`${base}/probe/long`, { headers: { 'x-request-id': 'trace-int-0003' } });
    const row = await rowFor('trace-int-0003');
    expect(row.code).toBe('CONFLICT');
    expect(row.message).toBe('c'.repeat(500));
  });

  it('a 404 writes no error_log row (it stays in the structured log line)', async () => {
    const res = await fetch(`${base}/nope?mobile=09171234567`, {
      headers: { 'x-request-id': 'trace-int-0004' },
    });
    expect(res.status).toBe(404);
    // A later 500 gets its row, so the 404 had its chance to be written first.
    await fetch(`${base}/probe/boom`, { headers: { 'x-request-id': 'trace-int-0005' } });
    await rowFor('trace-int-0005');
    await new Promise((r) => setTimeout(r, 100));
    const rows = await db.prisma.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from error_log where request_id = 'trace-int-0004'`;
    expect(rows[0]!.n).toBe(0);
  });

  it('a 403 writes one error_log row, with no code and no message', async () => {
    const res = await fetch(`${base}/probe/forbidden?mobile=09171234567`, {
      headers: { 'x-request-id': 'trace-int-0006' },
    });
    expect(res.status).toBe(403);
    const row = await rowFor('trace-int-0006');
    expect(row).toMatchObject({
      route: '/probe/forbidden',
      http_status: 403,
      code: null,
      message: null,
      error_class: 'ForbiddenException',
    });
    expect(row.row_text).not.toContain('09171234567');
  });

  it('the database refuses a route with a query string and an oversized message or stack', async () => {
    const insert = (route: string, message: string | null, stack: string | null) =>
      db.prisma.$executeRaw`insert into error_log (environment, error_class, route, message, stack)
        values ('test', 'Error', ${route}, ${message}, ${stack})`;
    await expect(insert('/a?token=x', null, null)).rejects.toThrow(/error_log_route_no_query/);
    await expect(insert('/a', 'm'.repeat(501), null)).rejects.toThrow(/error_log_message_length/);
    await expect(insert('/a', null, 's'.repeat(2001))).rejects.toThrow(/error_log_stack_length/);
  });
});
