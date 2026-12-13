import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { ErrorLogWriter, type ErrorLogEntry } from '../database/error-log.writer.js';
import { configureApp } from '../observability/configure-app.js';
import { captureStdout } from '../test-support/capture-stdout.js';
import { Public } from './perm.decorator.js';

@Public()
@Controller('probe')
class NotInScopeProbeController {
  @Get('scope')
  outside(): never {
    throw errors.notInScope();
  }
}

// FS-29 T1 (plan S8, Leo, issue #160): a NOT_IN_SCOPE AppError answers 403 with the failure envelope, not 500.
describe('NOT_IN_SCOPE AppError becomes a 403 envelope (unit, fake writer)', () => {
  it('returns 403, the code and the fixed message, and records the denial in error_log', async () => {
    const cap = captureStdout();
    const seen: ErrorLogEntry[] = [];
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [NotInScopeProbeController],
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
    const res = await fetch(`${await app.getUrl()}/probe/scope`, {
      headers: { 'x-request-id': 'trace-scope-1' },
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as {
      ok: boolean;
      error: { code: string; message: string };
      meta: { request_id: string };
    };
    expect(body.ok).toBe(false);
    expect(body.error).toMatchObject({ code: 'NOT_IN_SCOPE', message: 'Not available.' });
    expect(body.meta.request_id).toBe('trace-scope-1');
    const end = Date.now() + 3000;
    while (seen.length === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    expect(seen[0]).toMatchObject({ httpStatus: 403, code: 'NOT_IN_SCOPE' });
    await app.close();
    cap.stop();
  });
});
