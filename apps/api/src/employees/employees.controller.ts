import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { envelope, errors } from '@tdms/shared';
import type { AuthRequest } from '../auth/auth-http.js';
import { Perm } from '../authz/perm.decorator.js';
import { currentRequestId } from '../observability/request-context.js';
import { Clock } from '../settings/clock.port.js';
import { EmployeesService, type Actor } from './employees.service.js';

/**
 * Existing PERM ids only (plan L1, option A; no PERMISSIONS change; AMB-04 stays open): reads use PERM-061 (master
 * data view); create, edit and assignments use PERM-110 (Admin); deactivate and reactivate use PERM-114 (Admin edit
 * with a written reason).
 */
const READ = 'PERM-061';
const WRITE = 'PERM-110';
const CORRECT = 'PERM-114';

/** Employees are organisation-wide, so every route needs the `all` scope; a narrower scope is refused (fail closed). */
function actorOf(req: AuthRequest): Actor {
  if (req.authScopeKind !== 'all' || !req.authSession)
    throw errors.forbidden('You do not have permission to do this.');
  return { userId: req.authSession.user.userId, hrEmployeeNo: req.authSession.user.hrEmployeeNo };
}

/**
 * Employees API (FS-35; DATA-MODEL ENT-022, ENT-023). Every route carries one PERM marker. There is no delete route.
 * Every answer is the API envelope.
 */
@Controller('api/v1/employees')
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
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

  /** `employees.list`: `?include_inactive=true&page_size=1..50&cursor=<last id>`. */
  @Get()
  @Perm(READ)
  async list(@Req() req: AuthRequest, @Query() query: unknown) {
    actorOf(req);
    const { items, page } = await this.employees.list(query);
    return this.ok(items, page);
  }

  /** `employees.get`: the employee with its assignments. */
  @Get(':id')
  @Perm(READ)
  async get(@Req() req: AuthRequest, @Param('id') id: string) {
    actorOf(req);
    return this.ok(await this.employees.get(id));
  }

  /** `employees.create`: the employee and its first assignment. */
  @Post()
  @Perm(WRITE)
  async create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.ok(await this.employees.create(body, actorOf(req)));
  }

  /** `employees.update`: `{row_version, ...fields}`. Location and position change through an assignment. */
  @Patch(':id')
  @Perm(WRITE)
  async update(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.employees.update(id, body, actorOf(req)));
  }

  /** `employees.deactivate`: `{row_version, reason}`. The employee stays and keeps its history. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @Perm(CORRECT)
  async deactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.employees.deactivate(id, body, actorOf(req)));
  }

  /** `employees.reactivate`: `{row_version, reason}`. */
  @Post(':id/reactivate')
  @HttpCode(200)
  @Perm(CORRECT)
  async reactivate(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.employees.reactivate(id, body, actorOf(req)));
  }

  /** `employees.assignment_add`: `{location_id, position_id, effective_from, reason?}`. */
  @Post(':id/assignments')
  @Perm(WRITE)
  async addAssignment(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ok(await this.employees.addAssignment(id, body, actorOf(req)));
  }

  /** `employees.assignment_end_date`: `{effective_to}`; once only. There is no remove route. */
  @Post(':id/assignments/:assignmentId/end-date')
  @HttpCode(200)
  @Perm(WRITE)
  async endDateAssignment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('assignmentId') assignmentId: string,
    @Body() body: unknown,
  ) {
    return this.ok(await this.employees.endDateAssignment(id, assignmentId, body, actorOf(req)));
  }
}
