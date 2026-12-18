import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { ErrorLogWriter, type ErrorLogEntry } from '../database/error-log.writer.js';
import { captureStdout } from '../test-support/capture-stdout.js';
import { configureApp } from './configure-app.js';
import { Public } from '../authz/perm.decorator.js';

@Public()
@Controller('probe')
class ConflictProbeController {
  @Get('stale')
  stale(): never {
    throw errors.conflict({
      id: 'D1',
      name: 'secret column',
      row_version: 3,
      updated_at: '2026-11-13T00:00:00.000Z',
      updated_by_name: 'Juan',
    });
  }

  @Get('blocked')
  blocked(): never {
    throw new errors.AppError('BLOCKED_BY_RULE', 'Blocked.', { rule_id: 'RULE-145' });
  }
}

// FS-09 PR 2: a stale write (CONFLICT AppError) answers 409 with the failure envelope and the current record.
describe('CONFLICT AppError becomes a 409 envelope (unit, fake writer)', () => {
  it('returns 409, the code, and only the allowed current-record keys', async () => {
    const cap = captureStdout();
    const seen: ErrorLogEntry[] = [];
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ConflictProbeController],
    })
      .overrideProvider(ErrorLogWriter)
      .useValue({
        write: async (e: ErrorLogEntry) => {
          seen.push(e);
        },
      })
      .compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    const res = await fetch(`${await app.getUrl()}/probe/stale`, {
      headers: { 'x-request-id': 'trace-conflict-1' },
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      ok: boolean;
      error: { code: string; current: Record<string, unknown> };
      meta: { request_id: string };
    };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('CONFLICT');
    expect(body.error.current).toEqual({
      row_version: 3,
      updated_at: '2026-11-13T00:00:00.000Z',
      updated_by_name: 'Juan',
    });
    expect(body.meta.request_id).toBe('trace-conflict-1');
    const end = Date.now() + 3000;
    while (seen.length === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    expect(seen[0]).toMatchObject({ httpStatus: 409, code: 'CONFLICT' });
    await app.close();
    cap.stop();
  });
});

// FS-24: BLOCKED_BY_RULE answers 409 with the failure envelope, never a 500.
describe('BLOCKED_BY_RULE AppError becomes a 409 envelope (unit, fake writer)', () => {
  it('returns 409 and the code', async () => {
    const cap = captureStdout();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ConflictProbeController],
    })
      .overrideProvider(ErrorLogWriter)
      .useValue({ write: async () => undefined })
      .compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    const res = await fetch(`${await app.getUrl()}/probe/blocked`);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('BLOCKED_BY_RULE');
    await app.close();
    cap.stop();
  });
});
