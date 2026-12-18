import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import type { FileActor } from './file-owner.registry.js';
import { FilesService } from './files.service.js';
import { OrphanReportService } from './orphan-report.service.js';

/** API-CONTRACT 6.9 `files.upload`, `files.open`, `files.info`: PERM-130, then the owning record's rule. */
const FILE = 'PERM-130';
/** The orphan report is an Admin read: PERM-114 (Admin only), as the other FS-23 and FS-24 admin routes. */
const ADMIN = 'PERM-114';

/**
 * File routes (FS-25). The actor is read from the session only; a role or user id in the body is an unknown
 * field. No response carries a storage key, a path or a URL; a download is bytes inside the envelope.
 */
@Controller('api/v1')
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly orphans: OrphanReportService,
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

  private actor(req: AuthRequest): FileActor {
    if (!req.authSession || !req.authScopeKind)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return {
      userId: u.userId,
      hrEmployeeNo: u.hrEmployeeNo,
      roleCode: u.roleCode,
      scopeKind: req.authScopeKind,
    };
  }

  /** `files.upload`: `{kind, owner_ref{type,id}, name, mime, size, content_base64, client_ref}`. Audit `FILE.UPLOADED`. */
  @Post('files')
  @Perm(FILE)
  async upload(@Req() req: AuthRequest, @Body() body: unknown) {
    return envelope.success(await this.files.upload(body, this.actor(req)), this.meta());
  }

  /** `files.info`: metadata only. */
  @Get('files/:id')
  @Perm(FILE)
  async info(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.files.info(id, this.actor(req)), this.meta());
  }

  /** `files.open`: `{file_id, name, mime, size, content_base64}`. The permission is checked on every call. */
  @Get('files/:id/content')
  @Perm(FILE)
  async content(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.files.open(id, this.actor(req)), this.meta());
  }

  /** The orphan report: read-only, Admin only, organisation-wide. */
  @Get('admin/files/orphans')
  @Perm(ADMIN)
  async orphanReport(@Req() req: AuthRequest) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    return envelope.success(await this.orphans.report(), this.meta());
  }
}
