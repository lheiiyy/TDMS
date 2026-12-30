import { Controller, Get, Param, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from './clock.port.js';
import { SettingsReadService } from './settings-read.service.js';

/** PERMISSIONS Appendix A PERM-112 "Settings, lookups, rules" (Admin only here); FS-27a plan L1, option A. */
const SETTINGS = 'PERM-112';

/** `settings.list` and `settings.get` (FS-27a). Read only; `settings.set` is the separate SettingsWriteController (FS-40-SETTINGSEED). */
@Controller('api/v1/settings')
export class SettingsReadController {
  constructor(
    private readonly settings: SettingsReadService,
    private readonly clock: Clock,
  ) {}

  private meta() {
    const now = this.clock.now();
    return {
      requestId: currentRequestId() ?? 'unknown',
      serverTime: now.toISOString(),
      serverDate: this.clock.today(),
      build: process.env.BUILD_ID ?? 'dev',
    };
  }

  private check(req: AuthRequest): void {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
  }

  @Get()
  @Perm(SETTINGS)
  async list(@Req() req: AuthRequest) {
    this.check(req);
    return envelope.success(await this.settings.list(), this.meta());
  }

  @Get(':key')
  @Perm(SETTINGS)
  async get(@Req() req: AuthRequest, @Param('key') key: string) {
    this.check(req);
    return envelope.success(await this.settings.get(key), this.meta());
  }
}
