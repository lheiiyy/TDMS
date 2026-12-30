import { Body, Controller, Param, Put, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from './clock.port.js';
import { parseSettingWriteBody } from './settings-write.body.js';
import { SettingsService } from './settings.service.js';

/** PERMISSIONS Appendix A PERM-112 "Settings, lookups, rules" (Admin only here). */
const SETTINGS = 'PERM-112';

/**
 * `settings.set` (FS-40-SETTINGSEED). Saves one new version of a registered setting through `SettingsService.save`
 * (versioned, validated by the registry rule, audited `SETTING.CHANGED` in the same transaction). The actor is
 * read from the session only; an actor in the body is an unknown field.
 */
@Controller('api/v1/settings')
export class SettingsWriteController {
  constructor(
    private readonly settings: SettingsService,
    private readonly clock: Clock,
  ) {}

  @Put(':key')
  @Perm(SETTINGS)
  async set(@Req() req: AuthRequest, @Param('key') key: string, @Body() body: unknown) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const input = parseSettingWriteBody(body);
    const saved = await this.settings.save({
      key,
      value: input.value,
      effectiveFrom: input.effectiveFrom,
      supersedesId: input.supersedesId,
      reason: input.reason,
      userId: req.authSession.user.userId,
    });
    const now = this.clock.now();
    return envelope.success(saved, {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    });
  }
}
