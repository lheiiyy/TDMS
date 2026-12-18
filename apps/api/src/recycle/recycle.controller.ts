import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { RecycleService } from './recycle.service.js';

/** API-CONTRACT section 8.15 `admin.delete`, `admin.restore` and the Recycle bin reads: Admin only (D021). */
const BIN = 'PERM-114';

/**
 * Recycle bin (FS-24). Admin is organisation-wide, so every route needs the `all` scope. The actor is read from
 * the session only; a role or user id in the body is an unknown field.
 */
@Controller('api/v1')
export class RecycleController {
  constructor(
    private readonly recycle: RecycleService,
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

  private actor(req: AuthRequest) {
    if (req.authScopeKind !== 'all' || !req.authSession)
      throw errors.forbidden('You do not have permission to do this.');
    const user = req.authSession.user;
    return { userId: user.userId, hrEmployeeNo: user.hrEmployeeNo };
  }

  /** `admin.delete`: `{entity, id, row_version, reason}`. Audit `ADMIN.DELETED`. */
  @Post('admin/delete')
  @HttpCode(200)
  @Perm(BIN)
  async delete(@Req() req: AuthRequest, @Body() body: unknown) {
    const data = await this.recycle.delete(body, this.actor(req));
    return envelope.success(data, this.meta());
  }

  /** `admin.restore`: `{recycle_id, reason}`. Audit `ADMIN.RESTORED`. */
  @Post('admin/restore')
  @HttpCode(200)
  @Perm(BIN)
  async restore(@Req() req: AuthRequest, @Body() body: unknown) {
    const data = await this.recycle.restore(body, this.actor(req));
    return envelope.success(data, this.meta());
  }

  /** `recycle.list`: `?cursor=&limit=1..50`. */
  @Get('recycle')
  @Perm(BIN)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    this.actor(req);
    const { items, page } = await this.recycle.list(query);
    return envelope.success(items, this.meta(), { page });
  }

  /** `recycle.get`: one bin row with its snapshot. */
  @Get('recycle/:id')
  @Perm(BIN)
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    this.actor(req);
    return envelope.success(await this.recycle.get(id), this.meta());
  }
}
