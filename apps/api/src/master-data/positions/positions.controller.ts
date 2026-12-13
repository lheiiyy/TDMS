import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { Clock } from '../../settings/clock.port.js';
import { MASTER_WRITE, MasterRecordController, writer } from '../master-record.controller.js';
import { PositionsService } from './positions.service.js';

/**
 * Positions API (FS-29 T3; API-CONTRACT section 8.4 `positions.*`; DATA-MODEL ENT-013). Reads are
 * session-only (any signed-in role); writes carry PERM-061 (plan S5). Every answer is the API envelope.
 * No delete route.
 */
@Controller('api/v1/positions')
export class PositionsController extends MasterRecordController {
  constructor(
    private readonly positions: PositionsService,
    clock: Clock,
  ) {
    super(clock);
  }

  /** `positions.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.positions.list(query);
    return this.ok(items, page);
  }

  /** `positions.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.positions.get(id));
  }

  /** `positions.create`: `{name, level, requires_ho_techval}`. Audit `MASTER.POSITION.CREATED`. */
  @Post()
  @Perm(MASTER_WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.positions.create(body, writer(req)));
  }

  /** `positions.update`: `{row_version, name?, level?, requires_ho_techval?}`. Audit `MASTER.POSITION.UPDATED`. */
  @Patch(':id')
  @Perm(MASTER_WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.positions.update(id, body, writer(req)));
  }

  /** `positions.deactivate`: `{row_version, reason?}`. Audit `MASTER.POSITION.DEACTIVATED`. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.positions.deactivate(id, body, writer(req)));
  }

  /** `positions.reactivate`: `{row_version, reason?}`. Audit `MASTER.POSITION.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.positions.reactivate(id, body, writer(req)));
  }
}
