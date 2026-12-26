import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { PersonsService, type Actor } from './persons.service.js';

/**
 * Existing PERM ids only (plan L1, option A; no PERMISSIONS change): reads and the duplicate check use PERM-061
 * (master data view, M Sr A for now); create, edit and aliases use PERM-110 (Admin); deactivate and reactivate use
 * PERM-114 (Admin edit with a written reason).
 */
const READ = 'PERM-061';
const WRITE = 'PERM-110';
const CORRECT = 'PERM-114';

/** Persons are organisation-wide, so every route needs the `all` scope; a narrower scope is refused (fail closed). */
function actorOf(req: AuthRequest): Actor {
  if (req.authScopeKind !== 'all' || !req.authSession)
    throw errors.forbidden('You do not have permission to do this.');
  return { userId: req.authSession.user.userId, hrEmployeeNo: req.authSession.user.hrEmployeeNo };
}

/**
 * Persons API (FS-34; DATA-MODEL ENT-020, ENT-021). Every route carries one PERM marker. There is no delete route
 * and no alias remove route. Every answer is the API envelope.
 */
@Controller('api/v1/persons')
export class PersonsController {
  constructor(
    private readonly persons: PersonsService,
    private readonly clock: Clock,
  ) {}

  private ok(data: unknown, page?: unknown): envelope.SuccessEnvelope {
    const now = this.clock.now();
    return envelope.success(
      data,
      {
        requestId: currentRequestId() ?? 'unknown',
        serverTime: now.toISOString(),
        serverDate: this.clock.today(),
        build: process.env.BUILD_ID ?? 'dev',
      },
      page === undefined ? undefined : { page },
    );
  }

  /** `persons.list`: `?include_inactive=true&page_size=1..50&cursor=<last id>`. */
  @Get()
  @Perm(READ)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    actorOf(req);
    const { items, page } = await this.persons.list(query);
    return this.ok(items, page);
  }

  /** `persons.get`: the person with its aliases. */
  @Get(':id')
  @Perm(READ)
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    actorOf(req);
    return this.ok(await this.persons.get(id));
  }

  /** `persons.duplicate_check`: read only (D006). */
  @Post('duplicate-check')
  @HttpCode(200)
  @Perm(READ)
  async duplicateCheck(@Req() req: AuthRequest, @Body() body: unknown) {
    actorOf(req);
    return this.ok(await this.persons.duplicateCheck(body));
  }

  /** `persons.create`: a possible duplicate gives CONFLICT (a fixed message; read the matches with `duplicate-check`) unless `confirm_not_duplicate` and `reason` are sent. */
  @Post()
  @Perm(WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.persons.create(body, actorOf(req)));
  }

  /** `persons.update`: `{row_version, ...fields}`. */
  @Patch(':id')
  @Perm(WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.persons.update(id, body, actorOf(req)));
  }

  /** `persons.deactivate`: `{row_version, reason}`. The person stays and keeps its history. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(CORRECT)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.persons.deactivate(id, body, actorOf(req)));
  }

  /** `persons.reactivate`: `{row_version, reason}`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(CORRECT)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.persons.reactivate(id, body, actorOf(req)));
  }

  /** `persons.merge`: `{into_id}` previews; `{into_id, confirm: true, reason, row_version, into_row_version}` merges. */
  @Post(':id/merge')
  @HttpCode(200)
  @Perm(CORRECT)
  async merge(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.persons.merge(id, body, actorOf(req)));
  }

  /** `persons.alias_add`: `{alias_type, value, valid_from, valid_to?}`. */
  @Post(':id/aliases')
  @Perm(WRITE)
  async addAlias(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.persons.addAlias(id, body, actorOf(req)));
  }

  /** `persons.alias_end_date`: `{valid_to}`; once only. There is no remove route. */
  @Post(':id/aliases/:aliasId/end-date')
  @HttpCode(200)
  @Perm(WRITE)
  async endDateAlias(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('aliasId') aliasId: string,
    @Body() body: unknown,
  ) {
    return this.ok(await this.persons.endDateAlias(id, aliasId, body, actorOf(req)));
  }
}
