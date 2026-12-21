import { Controller, Get, Post, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { IntegrityService } from '../integrity/integrity.service.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { BackupService, type BackupActor } from './backup.service.js';

/** The Admin-only PERM id, as the FS-23, FS-24 and FS-25 admin routes (FS-26 plan L1, Leo's option A). No new PERM id. */
const ADMIN = 'PERM-114';

/**
 * Backup and integrity routes (FS-26). Admin only, organisation-wide; the actor is read from the session only.
 * No response carries a storage key, a path, a URL, a connection string or any row of the database. There is no
 * restore route: a restore is the CI drill or a reviewed manual procedure (PLAN section 15).
 */
@Controller('api/v1/admin')
export class BackupController {
  constructor(
    private readonly backups: BackupService,
    private readonly integrity: IntegrityService,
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

  private actor(req: AuthRequest): BackupActor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return { userId: u.userId, hrEmployeeNo: u.hrEmployeeNo };
  }

  /** Takes an on-demand backup now. Audit `BACKUP.CREATED`; `BACKUP.PRUNED` when retention removes older ones. */
  @Post('backups')
  @Perm(ADMIN)
  async take(@Req() req: AuthRequest) {
    return envelope.success(await this.backups.take('on_demand', this.actor(req)), this.meta());
  }

  /** The stored backups, newest first, with the manifest summary. */
  @Get('backups')
  @Perm(ADMIN)
  async list(@Req() req: AuthRequest) {
    this.actor(req);
    return envelope.success({ backups: await this.backups.list() }, this.meta());
  }

  /** Runs the read-only integrity job and returns its report. Audit `INTEGRITY.RUN`. */
  @Post('integrity')
  @Perm(ADMIN)
  async runIntegrity(@Req() req: AuthRequest) {
    return envelope.success(await this.integrity.run(this.actor(req)), this.meta());
  }
}
