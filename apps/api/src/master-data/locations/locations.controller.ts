import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthRequest } from '../../auth/auth-http.js';
import { Perm, SessionOnly } from '../../authz/perm.decorator.js';
import { Clock } from '../../settings/clock.port.js';
import { MASTER_WRITE, MasterRecordController, writer } from '../master-record.controller.js';
import { LocationsService } from './locations.service.js';

/**
 * Locations API (FS-29 T9; API-CONTRACT section 8.4 `locations.*`; DATA-MODEL ENT-012; WF-011). Reads are
 * session-only: every signed-in role reads every location for now (plan S6); writes carry PERM-061
 * (plan S5), deactivation included. Every answer is the API envelope. No delete route.
 */
@Controller('api/v1/locations')
export class LocationsController extends MasterRecordController {
  constructor(
    private readonly locations: LocationsService,
    clock: Clock,
  ) {
    super(clock);
  }

  /** `locations.list`: `?status=active|inactive|all&page_size=1..50&cursor=<last id>`. */
  @Get()
  @SessionOnly()
  async list(@Query() query: unknown) {
    const { items, page } = await this.locations.list(query);
    return this.ok(items, page);
  }

  /** `locations.get`. */
  @Get(':id')
  @SessionOnly()
  async get(@Param('id') id: string) {
    return this.ok(await this.locations.get(id));
  }

  /** `locations.create`: `{location_type, name, brand_id, region_id?, date_opened?, ...}`. Audit `LOCATION.CREATED`. */
  @Post()
  @Perm(MASTER_WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.locations.create(body, writer(req)));
  }

  /** `locations.update`: `{row_version, ...fields}`. Audit `LOCATION.UPDATED`. */
  @Patch(':id')
  @Perm(MASTER_WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.locations.update(id, body, writer(req)));
  }

  /**
   * `locations.deactivate` (WF-011): `{row_version, reason, effective_date?}`; the reason is required.
   * Audit `LOCATION.DEACTIVATED` and one status_history row.
   */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.locations.deactivate(id, body, writer(req)));
  }

  /** `locations.reactivate`: `{row_version, reason?}`. Audit `LOCATION.REACTIVATED`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(MASTER_WRITE)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.locations.reactivate(id, body, writer(req)));
  }
}
