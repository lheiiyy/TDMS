import 'reflect-metadata';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { errors } from '@tdms/shared';
import { AppModule } from '../app.module.js';
import { ErrorLogWriter } from '../database/error-log.writer.js';
import { captureStdout } from '../test-support/capture-stdout.js';
import { configureApp } from './configure-app.js';
import { Public } from '../authz/perm.decorator.js';

@Public()
@Controller('probe')
class ConfigMissingProbeController {
  @Get('config')
  config(): never {
    throw errors.configMissing('No approved value for setting CFG-001.');
  }
}

// FS-14 PR 4: sign-in before CFG-001 to CFG-003 are seeded must not be a plain 500.
describe('CONFIG_MISSING AppError becomes a 503 envelope', () => {
  it('returns 503 and the failure envelope with the code', async () => {
    const cap = captureStdout();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ConfigMissingProbeController],
    })
      .overrideProvider(ErrorLogWriter)
      .useValue({ write: async () => undefined })
      .compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    const res = await fetch(`${await app.getUrl()}/probe/config`);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('CONFIG_MISSING');
    await app.close();
    cap.stop();
  });
});
