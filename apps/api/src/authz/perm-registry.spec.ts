import 'reflect-metadata';
import { Controller, Get, Post, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { permissionMatrix } from '@tdms/shared';
import { AUTH_ENDPOINT_KEY, type AuthEndpointMeta } from '../auth/auth-endpoint-meta.js';
import { AppModule } from '../app.module.js';
import { Perm, Public } from './perm.decorator.js';

/**
 * The only public endpoints (CLAUDE.md, Layers; no other public endpoint without Leo's OK). FS-17: the
 * two password reset routes, public by nature (Leo's OK, issue #164, decision 3).
 */
const PUBLIC_ROUTES = [
  'GET /health',
  'GET /ready',
  'POST /api/v1/auth/sign-in',
  'POST /api/v1/auth/password-reset/request',
  'POST /api/v1/auth/password-reset/complete',
];
/**
 * Session required, any role, no PERM id: the pre-authorization methods of API-CONTRACT section 5 (FS-18
 * plan L3), and the two master data reads of brands, which API-CONTRACT section 8.4 gives to every
 * signed-in role ("view all"; Leo, FS-28 plan L2, these two routes only).
 */
const SESSION_ONLY_ROUTES = [
  'POST /api/v1/auth/sign-out',
  'GET /api/v1/auth/me',
  'POST /api/v1/auth/change-password',
  'GET /api/v1/brands',
  'GET /api/v1/brands/:id',
  // FS-29 (plan S5): the same two session-only reads for each new master data entity.
  'GET /api/v1/regions',
  'GET /api/v1/regions/:id',
  'GET /api/v1/positions',
  'GET /api/v1/positions/:id',
  'GET /api/v1/stations',
  'GET /api/v1/stations/:id',
  'GET /api/v1/programs',
  'GET /api/v1/programs/:id',
  // FS-29 PR 2 (plan S5 and S6): locations, read by every signed-in role for now.
  'GET /api/v1/locations',
  'GET /api/v1/locations/:id',
];
/** FS-28: every brands write carries PERM-061 (API-CONTRACT section 8.4; plan L2). No delete route (plan L3). */
const BRAND_WRITE_ROUTES = [
  'POST /api/v1/brands',
  'PATCH /api/v1/brands/:id',
  'POST /api/v1/brands/:id/deactivate',
  'POST /api/v1/brands/:id/reactivate',
];

/** FS-29 (plan S5): the master data entities whose writes carry PERM-061 and whose reads are session-only. */
const MASTER_ENTITIES = ['regions', 'positions', 'stations', 'programs', 'locations'];
const writeRoutes = (e: string): string[] => [
  `POST /api/v1/${e}`,
  `PATCH /api/v1/${e}/:id`,
  `POST /api/v1/${e}/:id/deactivate`,
  `POST /api/v1/${e}/:id/reactivate`,
];

interface Route {
  key: string;
  meta: AuthEndpointMeta | undefined;
}

const join = (a: string, b: string): string =>
  '/' +
  [a, b]
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');

/** Every route of the given controller classes with its marker (method marker wins over the class marker). */
function routesOf(controllers: readonly (new (...args: never[]) => object)[]): Route[] {
  const routes: Route[] = [];
  for (const cls of controllers) {
    const base = (Reflect.getMetadata(PATH_METADATA, cls) as string | undefined) ?? '/';
    const proto = cls.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (typeof handler !== 'function') continue;
      const verb = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (verb === undefined) continue;
      const path = (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ?? '/';
      const meta = (Reflect.getMetadata(AUTH_ENDPOINT_KEY, handler) ??
        Reflect.getMetadata(AUTH_ENDPOINT_KEY, cls)) as AuthEndpointMeta | undefined;
      routes.push({ key: `${RequestMethod[verb]} ${join(base, path)}`, meta });
    }
  }
  return routes;
}

/** The rule of FS-18 request item 3. Returns one message per violation. */
function violations(routes: readonly Route[]): string[] {
  const out: string[] = [];
  const keys = routes.map((r) => r.key);
  for (const k of [...PUBLIC_ROUTES, ...SESSION_ONLY_ROUTES])
    if (!keys.includes(k)) out.push(`listed route does not exist: ${k}`);
  for (const r of routes) {
    if (!r.meta) out.push(`no marker (PERM id) on ${r.key}`);
    else if (r.meta.kind === 'public' && !PUBLIC_ROUTES.includes(r.key))
      out.push(`public route not on the allowed list: ${r.key}`);
    else if (r.meta.kind === 'session' && !SESSION_ONLY_ROUTES.includes(r.key))
      out.push(`session-only route not on the allowed list: ${r.key}`);
    else if (r.meta.kind === 'perm' && !permissionMatrix.isPermId(r.meta.perm ?? ''))
      out.push(`unknown PERM id on ${r.key}: ${String(r.meta.perm)}`);
    if (r.meta?.kind !== 'public' && PUBLIC_ROUTES.includes(r.key))
      out.push(`${r.key} must be public`);
    if (r.meta?.kind !== 'session' && SESSION_ONLY_ROUTES.includes(r.key))
      out.push(`${r.key} must be session-only`);
  }
  return out;
}

describe('PERM registry (FS-18 request item 3)', () => {
  it('every controller endpoint of the app carries a PERM id, or is one of the listed exceptions', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile();
    const controllers = moduleRef
      .get(DiscoveryService)
      .getControllers()
      .map((w) => w.metatype)
      .filter((m): m is new (...args: never[]) => object => typeof m === 'function');
    const routes = routesOf(controllers);
    expect(routes.length).toBeGreaterThanOrEqual(12);
    expect(violations(routes)).toEqual([]);
    // FS-17: the public routes are exactly the five listed; the reset routes carry @Public().
    expect(
      routes
        .filter((r) => r.meta?.kind === 'public')
        .map((r) => r.key)
        .sort(),
    ).toEqual([...PUBLIC_ROUTES].sort());
    // FS-20 (plan L1, option A): five delegation routes, each on an existing PERM id; no approve route (FS-19 decides).
    expect(
      Object.fromEntries(
        routes
          .filter((r) => r.key.includes('/api/v1/delegations'))
          .map((r) => [r.key, r.meta?.perm]),
      ),
    ).toEqual({
      'POST /api/v1/delegations': 'PERM-101',
      'GET /api/v1/delegations': 'PERM-100',
      'GET /api/v1/delegations/:id': 'PERM-100',
      'POST /api/v1/delegations/:id/cancel': 'PERM-101',
      'POST /api/v1/delegations/:id/end': 'PERM-103',
    });
    // FS-28: the brands routes are exactly the two session-only reads and the four PERM-061 writes.
    const brands = routes.filter((r) => r.key.includes('/api/v1/brands'));
    expect(brands.map((r) => r.key).sort()).toEqual(
      ['GET /api/v1/brands', 'GET /api/v1/brands/:id', ...BRAND_WRITE_ROUTES].sort(),
    );
    for (const r of brands.filter((x) => BRAND_WRITE_ROUTES.includes(x.key)))
      expect({ route: r.key, kind: r.meta?.kind, perm: r.meta?.perm }).toEqual({
        route: r.key,
        kind: 'perm',
        perm: 'PERM-061',
      });
    // FS-29: each new entity has exactly the two session-only reads and the four PERM-061 writes.
    for (const e of MASTER_ENTITIES) {
      const mine = routes.filter((r) => r.key.split(' ')[1]!.split('/')[3] === e);
      expect(mine.map((r) => r.key).sort()).toEqual(
        [`GET /api/v1/${e}`, `GET /api/v1/${e}/:id`, ...writeRoutes(e)].sort(),
      );
      for (const r of mine.filter((x) => writeRoutes(e).includes(x.key)))
        expect({ route: r.key, kind: r.meta?.kind, perm: r.meta?.perm }).toEqual({
          route: r.key,
          kind: 'perm',
          perm: 'PERM-061',
        });
    }
    // FS-34 (plan L1, option A): the person routes are exactly these ten, each on an existing PERM id.
    expect(
      Object.fromEntries(
        routes.filter((r) => r.key.includes('/api/v1/persons')).map((r) => [r.key, r.meta?.perm]),
      ),
    ).toEqual({
      'GET /api/v1/persons': 'PERM-061',
      'GET /api/v1/persons/:id': 'PERM-061',
      'POST /api/v1/persons/duplicate-check': 'PERM-061',
      'POST /api/v1/persons': 'PERM-110',
      'PATCH /api/v1/persons/:id': 'PERM-110',
      'POST /api/v1/persons/:id/aliases': 'PERM-110',
      'POST /api/v1/persons/:id/aliases/:aliasId/end-date': 'PERM-110',
      'POST /api/v1/persons/:id/deactivate': 'PERM-114',
      'POST /api/v1/persons/:id/reactivate': 'PERM-114',
      'POST /api/v1/persons/:id/merge': 'PERM-114',
    });
    // FS-35 (plan L1, option A): the employee routes are exactly these eight, each on an existing PERM id.
    expect(
      Object.fromEntries(
        routes.filter((r) => r.key.includes('/api/v1/employees')).map((r) => [r.key, r.meta?.perm]),
      ),
    ).toEqual({
      'GET /api/v1/employees': 'PERM-061',
      'GET /api/v1/employees/:id': 'PERM-061',
      'POST /api/v1/employees': 'PERM-110',
      'PATCH /api/v1/employees/:id': 'PERM-110',
      'POST /api/v1/employees/:id/deactivate': 'PERM-114',
      'POST /api/v1/employees/:id/reactivate': 'PERM-114',
      'POST /api/v1/employees/:id/assignments': 'PERM-110',
      'POST /api/v1/employees/:id/assignments/:assignmentId/end-date': 'PERM-110',
    });
    // FS-36 (plan L1, option A): the deactivation request routes use PERM-115; the decision stays on the approvals route.
    expect(
      Object.fromEntries(
        routes
          .filter((r) => r.key.includes('/api/v1/deactivations'))
          .map((r) => [r.key, r.meta?.perm]),
      ),
    ).toEqual({
      'POST /api/v1/deactivations': 'PERM-115',
      'POST /api/v1/deactivations/:approvalId/withdraw': 'PERM-115',
    });
    // FS-25: the file routes are exactly three PERM-130 routes and the Admin-only orphan report (PERM-114).
    const files = routes.filter((r) => /\/api\/v1\/(admin\/)?files/.test(r.key));
    expect(files.map((r) => `${r.key} ${r.meta?.perm}`).sort()).toEqual(
      [
        'GET /api/v1/admin/files/orphans PERM-114',
        'GET /api/v1/files/:id PERM-130',
        'GET /api/v1/files/:id/content PERM-130',
        'POST /api/v1/files PERM-130',
      ].sort(),
    );
    // FS-26 (plan L1, option A): the backup and integrity routes are exactly three PERM-114 routes; no restore route.
    const backup = routes.filter((r) =>
      /\/api\/v1\/admin\/(backups|integrity|maintenance)/.test(r.key),
    );
    expect(backup.map((r) => `${r.key} ${r.meta?.perm}`).sort()).toEqual(
      [
        'GET /api/v1/admin/backups PERM-114',
        'POST /api/v1/admin/backups PERM-114',
        'POST /api/v1/admin/integrity PERM-114',
      ].sort(),
    );
    // FS-22: the EXECom flag route carries PERM-117 and the two matrix routes PERM-118; no new public route.
    const fs22 = routes.filter((r) =>
      /\/api\/v1\/admin\/(permission-matrix|users\/:id\/execom-flag)/.test(r.key),
    );
    expect(fs22.map((r) => `${r.key} ${r.meta?.kind} ${r.meta?.perm}`).sort()).toEqual(
      [
        'GET /api/v1/admin/permission-matrix perm PERM-118',
        'PUT /api/v1/admin/permission-matrix perm PERM-118',
        'PUT /api/v1/admin/users/:id/execom-flag perm PERM-117',
      ].sort(),
    );
    // FS-27a (plan L1, option A): the read routes, each on an existing PERM id; read methods only.
    const fs27a = routes.filter((r) =>
      /\/api\/v1\/(settings|lookups|holidays|admin\/users(\/:id)?$)/.test(r.key),
    );
    expect(fs27a.map((r) => `${r.key} ${r.meta?.kind} ${r.meta?.perm}`).sort()).toEqual(
      [
        'GET /api/v1/admin/users perm PERM-110',
        'GET /api/v1/admin/users/:id perm PERM-110',
        'POST /api/v1/admin/users perm PERM-110', // FS-21 create
        'GET /api/v1/settings perm PERM-112',
        'GET /api/v1/settings/:key perm PERM-112',
        'PUT /api/v1/settings/:key perm PERM-112', // FS-40-SETTINGSEED: settings.set
        'GET /api/v1/lookups perm PERM-061',
        'GET /api/v1/lookups/:group perm PERM-061',
        'GET /api/v1/holidays perm PERM-061',
      ].sort(),
    );
    // FS-21: the role and status routes carry PERM-110 (the deactivate direction also checks PERM-115 in the
    // handler); none is public.
    const fs21 = routes.filter((r) => /\/api\/v1\/admin\/users\/:id\/(role|status)$/.test(r.key));
    expect(fs21.map((r) => `${r.key} ${r.meta?.kind} ${r.meta?.perm}`).sort()).toEqual(
      [
        'PUT /api/v1/admin/users/:id/role perm PERM-110',
        'PUT /api/v1/admin/users/:id/status perm PERM-110',
      ].sort(),
    );
    await moduleRef.close();
  });

  it('fails on a route with no PERM id (fixture)', () => {
    @Controller('fixture')
    class Unmarked {
      @Get('x')
      x(): void {}
    }
    expect(violations(routesOf([Unmarked]))).toContain('no marker (PERM id) on GET /fixture/x');
  });

  it('fails on an extra public route (fixture)', () => {
    @Controller('fixture')
    class ExtraPublic {
      @Get('open')
      @Public()
      open(): void {}
    }
    expect(violations(routesOf([ExtraPublic]))).toContain(
      'public route not on the allowed list: GET /fixture/open',
    );
  });

  it('passes a marked route and refuses an unknown PERM id at load time', () => {
    @Controller('fixture')
    class Marked {
      @Post('y')
      @Perm('PERM-010')
      y(): void {}
    }
    const found = violations(routesOf([Marked])).filter((v) => v.includes('/fixture/'));
    expect(found).toEqual([]);
    expect(() => Perm('PERM-999' as never)).toThrow(/Unknown PERM id/);
  });
});
