import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { Clock } from '../../settings/clock.port.js';
import { MASTER_WRITE, MasterRecordController, writer } from '../master-record.controller.js';
import { StationsService } from './stations.service.js';

/**
 * Stations API (FS-29 T4; API-CONTRACT section 8.4 `stations.*`; DATA-MODEL ENT-014). Reads are
 * session-only (any signed-in role); writes carry PERM-061 (plan S5). Every answer is the API envelope.
 * No delete route.
 */
@Controller('api/v1/stations')
export class StationsController extends MasterRecordController {
  constructor(
    private readonly stations: StationsService,
    clock: Clock,
  ) {
    super(clock);
  }

  /** `stations.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.stations.list(query);
    return this.ok(items, page);
  }

  /** `stations.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.stations.get(id));
  }

  /** `stations.create`: `{name, certification_required, validity_months?}`. Audit `MASTER.STATION.CREATED`. */
  @Post()
  @Perm(MASTER_WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.stations.create(body, writer(req)));
  }

  /** `stations.update`: `{row_version, name?, certification_required?, validity_months?}`. Audit `MASTER.STATION.UPDATED`. */
  @Patch(':id')
  @Perm(MASTER_WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.stations.update(id, body, writer(req)));
  }

  /** `stations.deactivate`: `{row_version, reason?}`. Audit `MASTER.STATION.DEACTIVATED`. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.stations.deactivate(id, body, writer(req)));
  }

  /** `stations.reactivate`: `{row_version, reason?}`. Audit `MASTER.STATION.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.stations.reactivate(id, body, writer(req)));
  }
}
