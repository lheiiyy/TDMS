import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { QueueService } from './queue.service.js';

/**
 * API-CONTRACT section 8.10: reassign or close the open items of a deactivated person. PERM-116 as it stands
 * (Supervisor, Manager, Senior Training Manager; Admin is not allowed: Leo, issue #181, L1 option A).
 */
const QUEUE = 'PERM-116';

/** The reassignment queue (FS-24). The queue is organisation-wide, so every route needs the `all` scope. */
@Controller('api/v1/queue')
export class QueueController {
  constructor(
    private readonly queue: QueueService,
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

  /** `queue.list`: `?cursor=&limit=1..50&status=`. */
  @Get()
  @Perm(QUEUE)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    this.actor(req);
    const { items, page } = await this.queue.list(query);
    return envelope.success(items, this.meta(), { page });
  }

  /** `queue.reassign`: `{row_version, new_assignee, remark?}`. Audit `QUEUE.REASSIGNED`. */
  @Post(':id/reassign')
  @HttpCode(200)
  @Perm(QUEUE)
  async reassign(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.queue.reassign(id, body, this.actor(req)), this.meta());
  }

  /** `queue.close`: `{row_version, reason}`. Audit `QUEUE.CLOSED`. */
  @Post(':id/close')
  @HttpCode(200)
  @Perm(QUEUE)
  async close(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return envelope.success(await this.queue.close(id, body, this.actor(req)), this.meta());
  }
}
