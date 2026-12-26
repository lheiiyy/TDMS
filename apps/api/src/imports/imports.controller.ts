import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import type { ImportActor } from './importer.port.js';
import { ImportsService } from './imports.service.js';

/**
 * API-CONTRACT section 8.8 `import.*` (FS-31, plan L2 and L5, option A; no new PERM id). Every route is gated by
 * PERM-044 (the matrix cell for Admin is now Y). PERM-045 (FLAG-001 only) is a qualifier the matrix cannot hold, so the
 * service applies it to verify, commit and reject: a trainee import needs a FLAG-001 holder who is not the submitter,
 * any other kind needs an Admin. The service also refuses the whole `tdd_team` kind to anyone but an Admin (FS-37).
 * The actor comes from the session only; the routes are organisation-wide (scope `all`).
 */
@Controller('api/v1/imports')
export class ImportsController {
  constructor(
    private readonly imports: ImportsService,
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

  private actor(req: AuthRequest): ImportActor {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const u = req.authSession.user;
    return { userId: u.userId, hrEmployeeNo: u.hrEmployeeNo, roleCode: u.roleCode };
  }

  /** `import.start`: `{kind}`. Audit `IMPORT.STARTED`. */
  @Post()
  @Perm('PERM-044')
  async start(@Req() req: AuthRequest, @Body() body: unknown) {
    return envelope.success(await this.imports.start(body, this.actor(req)), this.meta());
  }

  /** `import.list`: `?cursor=&limit=1..50`. */
  @Get()
  @Perm('PERM-044')
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    const { items, page } = await this.imports.list(query, this.actor(req));
    return envelope.success(items, this.meta(), { page });
  }

  /** `import.get`: the batch with its review report. */
  @Get(':id')
  @Perm('PERM-044')
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.imports.get(id, this.actor(req)), this.meta());
  }

  /** `import.upload`: `{file_name, csv}` (UTF-8 CSV text). Audit `IMPORT.UPLOADED`. */
  @Post(':id/upload')
  @HttpCode(200)
  @Perm('PERM-044')
  async upload(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.imports.upload(id, body, this.actor(req)), this.meta());
  }

  /** `import.validate`: the dry run. Writes no target record. Audit `IMPORT.VALIDATED`. */
  @Post(':id/validate')
  @HttpCode(200)
  @Perm('PERM-044')
  async validate(@Req() req: AuthRequest, @Param('id') id: string) {
    return envelope.success(await this.imports.validate(id, this.actor(req)), this.meta());
  }

  /** `import.rows`: `?status=&after=<row_no>&limit=1..200`. */
  @Get(':id/rows')
  @Perm('PERM-044')
  async rows(@Req() req: AuthRequest, @Param('id') id: string, @Query() query: unknown) {
    const { items, page } = await this.imports.rows(id, query, this.actor(req));
    return envelope.success(items, this.meta(), { page });
  }

  /** `import.rows.fix` / `skip`: `{row_version, decision: fix | skip | accept, values?}`. */
  @Patch(':id/rows/:rowId')
  @Perm('PERM-044')
  async patchRow(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() body: unknown,
  ) {
    return envelope.success(
      await this.imports.patchRow(id, rowId, body, this.actor(req)),
      this.meta(),
    );
  }

  /** `import.submit`: `{row_version}`. Audit `IMPORT.SUBMITTED`. */
  @Post(':id/submit')
  @HttpCode(200)
  @Perm('PERM-044')
  async submit(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.imports.submit(id, body, this.actor(req)), this.meta());
  }

  /** `import.verify`: `{row_version}`. Audit `IMPORT.VERIFIED`. */
  @Post(':id/verify')
  @HttpCode(200)
  @Perm('PERM-044')
  async verify(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.imports.verify(id, body, this.actor(req)), this.meta());
  }

  /** `import.commit`: `{row_version}`; a backup is taken first. Audit `IMPORT.COMMITTED`. */
  @Post(':id/commit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Perm('PERM-044')
  async commit(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.imports.commit(id, body, this.actor(req)), this.meta());
  }

  /** `import.reject`: `{row_version, reason}`. Audit `IMPORT.REJECTED`. */
  @Post(':id/reject')
  @HttpCode(200)
  @Perm('PERM-044')
  async reject(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.imports.reject(id, body, this.actor(req)), this.meta());
  }
}
