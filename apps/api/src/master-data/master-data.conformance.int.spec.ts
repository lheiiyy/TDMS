import {
  ROLES,
  startMasterDataHttp,
  type MasterDataHttp,
  type Role,
} from '../test-support/master-data-http.js';

/**
 * One master data entity as the conformance test drives it (FS-29 request item 5): brands, the four PR 1
 * entities and, from PR 2 (T10), locations.
 */
interface Descriptor {
  /** Route segment under /api/v1. */
  route: string;
  /** Table name; also the `entity` of its audit and history rows. */
  table: string;
  /** FS-07 id prefix. */
  prefix: string;
  /** Audit action prefix (API-CONTRACT section 8.4; plan S5). */
  audit: string;
  /** A valid create body; `n` makes the name (and any code) unique. */
  valid: (n: number) => Record<string, unknown>;
  /** Bodies the shared rules refuse, with the expected `path:CODE` list. */
  invalid: [Record<string, unknown>, string[]][];
  /** A valid change for an update (row_version is added by the test). */
  change: Record<string, unknown>;
  /** Rows the entity needs before a create (for example lookup values). */
  setup?: (h: MasterDataHttp) => Promise<void>;
}

const DESCRIPTORS: Descriptor[] = [
  {
    route: 'brands',
    table: 'brands',
    prefix: 'BRD',
    audit: 'MASTER.BRAND',
    valid: (n) => ({ code: `CF${n}`, name: `Conformance brand ${n}` }),
    invalid: [
      [{ code: 'cf', name: 'X' }, ['code:FORMAT']],
      [{ code: 'CF' }, ['name:REQUIRED']],
    ],
    change: { colour: '#123456' },
  },
  {
    route: 'regions',
    table: 'regions',
    prefix: 'REG',
    audit: 'MASTER.REGION',
    valid: (n) => ({ name: `Conformance region ${n}` }),
    invalid: [
      [{}, ['name:REQUIRED']],
      [{ name: 'x'.repeat(81) }, ['name:LENGTH']],
    ],
    change: { name: 'Conformance region renamed' },
  },
  {
    route: 'positions',
    table: 'positions',
    prefix: 'POS',
    audit: 'MASTER.POSITION',
    valid: (n) => ({
      name: `Conformance position ${n}`,
      level: 'staff',
      requires_ho_techval: false,
    }),
    invalid: [
      [{ name: 'P', level: 'chef', requires_ho_techval: false }, ['level:ENUM']],
      [{ name: 'P', level: 'staff' }, ['requires_ho_techval:REQUIRED']],
    ],
    change: { level: 'manager' },
  },
  {
    route: 'stations',
    table: 'stations',
    prefix: 'STN',
    audit: 'MASTER.STATION',
    valid: (n) => ({
      name: `Conformance station ${n}`,
      certification_required: true,
      validity_months: 12,
    }),
    invalid: [
      [{ name: 'S', certification_required: true }, ['validity_months:REQUIRED']],
      [{ name: 'S', certification_required: true, validity_months: 0 }, ['validity_months:RANGE']],
    ],
    change: { validity_months: 24 },
  },
  {
    route: 'programs',
    table: 'training_programs',
    prefix: 'PRG',
    audit: 'PROGRAM',
    valid: (n) => ({
      name: `Conformance program ${n}`,
      training_type: 'conformance',
      duration_days: 5,
      has_post_test: true,
    }),
    invalid: [
      [
        { name: 'P', training_type: 'conformance', duration_days: 0, has_post_test: true },
        ['duration_days:RANGE'],
      ],
      [
        { name: 'P', training_type: 'unknown', duration_days: 5, has_post_test: true },
        ['training_type:VALUE'],
      ],
    ],
    change: { duration_days: 10 },
    setup: async (h) => {
      await h.db.prisma.$executeRawUnsafe(
        `insert into lookups (id, category, value, label)
         values ('LKP-0901', 'training_type', 'conformance', 'Conformance')`,
      );
    },
  },
  {
    route: 'locations',
    table: 'locations',
    prefix: 'LOC',
    audit: 'LOCATION',
    valid: (n) => ({
      location_type: 'conformance',
      name: `Conformance location ${n}`,
      brand_id: 'BRD-0901',
    }),
    invalid: [
      [{ location_type: 'conformance', name: 'L' }, ['brand_id:REQUIRED']],
      [
        {
          location_type: 'conformance',
          name: 'L',
          brand_id: 'BRD-0901',
          date_opened: '2026-05-01',
          date_closed: '2026-04-30',
        },
        ['date_closed:RANGE'],
      ],
      [{ location_type: 'unknown', name: 'L', brand_id: 'BRD-0901' }, ['location_type:VALUE']],
    ],
    change: { address: '2 Conformance Street' },
    setup: async (h) => {
      await h.db.prisma.$executeRawUnsafe(
        `insert into lookups (id, category, value, label)
         values ('LKP-0902', 'location_type', 'conformance', 'Conformance')`,
      );
      await h.db.prisma.$executeRawUnsafe(
        `insert into brands (id, code, name) values ('BRD-0901', 'CONF', 'Conformance brand')`,
      );
    },
  },
];

/** The marker that makes the probe trigger refuse an audit row (test database only). */
const PROBE = 'ROLLBACK-PROBE';

// FS-29 T6 (request item 5): every master data entity is held to the same behaviour over HTTP: validation,
// unknown field, allow and deny per role from the FS-18 seed, the audit row in the same transaction as the
// change, row_version 409, unknown id 404, deactivate and reactivate, and no DELETE route.
describe('Master data conformance (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;
  let writers: Role[];
  const fields = (body: { error?: { fields?: { path: string; code: string }[] } }) =>
    (body.error?.fields ?? []).map((x) => `${x.path}:${x.code}`);

  beforeAll(async () => {
    h = await startMasterDataHttp();
    for (const d of DESCRIPTORS) await d.setup?.(h);
    // The roles the FS-18 seed lets write master data (PERM-061), read from the seeded matrix.
    writers = (
      await h.db.prisma.$queryRawUnsafe<{ role_code: Role }[]>(
        `select distinct role_code from role_permissions
         where permission_code = 'PERM-061' and decision = 'allow' order by role_code`,
      )
    ).map((r) => r.role_code);
    // A failure after the change: refuse any audit row that carries the probe marker, so the request
    // fails after the business write. The write must then roll back with it.
    await h.db.prisma.$executeRawUnsafe(
      `create function conformance_probe() returns trigger language plpgsql as $$
       begin
         if new.reason = '${PROBE}' or new.new_value->>'name' like '${PROBE}%' then
           raise exception 'conformance probe';
         end if;
         return new;
       end;
       $$`,
    );
    await h.db.prisma.$executeRawUnsafe(
      `create trigger conformance_probe before insert on audit_log
       for each row execute function conformance_probe()`,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('the seed gives PERM-061 to Manager, Senior and Admin only (API-CONTRACT section 8.4)', () => {
    expect(writers).toEqual(['admin', 'manager', 'senior']);
  });

  describe.each(DESCRIPTORS)('$route', (d) => {
    const path = `/api/v1/${d.route}`;
    let n = 0;
    const create = async (role: Role = 'admin') => {
      n += 1;
      return h.call('POST', path, { role, body: d.valid(n) });
    };
    const versionOf = async (id: string): Promise<number> =>
      (
        await h.db.prisma.$queryRawUnsafe<{ row_version: number }[]>(
          `select row_version from ${d.table} where id = $1`,
          id,
        )
      )[0]!.row_version;

    it('validation: the shared rules refuse bad bodies with VALIDATION 400 and the field codes', async () => {
      for (const [body, want] of d.invalid) {
        const r = await h.call('POST', path, { role: 'admin', body });
        expect({
          body,
          status: r.status,
          code: r.body?.error?.code,
          fields: fields(r.body),
        }).toEqual({ body, status: 400, code: 'VALIDATION', fields: want });
      }
    });

    it('an unknown field is refused with UNKNOWN_FIELD on create and on update', async () => {
      const r = await h.call('POST', path, {
        role: 'admin',
        body: { ...d.valid(999), bogus_field: 1 },
      });
      expect({ status: r.status, fields: fields(r.body) }).toEqual({
        status: 400,
        fields: ['bogus_field:UNKNOWN_FIELD'],
      });
      const made = await create();
      const u = await h.call('PATCH', `${path}/${made.body.data.id}`, {
        role: 'admin',
        body: { row_version: 1, status: 'inactive' },
      });
      expect({ status: u.status, fields: fields(u.body) }).toEqual({
        status: 400,
        fields: ['status:UNKNOWN_FIELD'],
      });
    });

    it.each(ROLES)('role %s: reads allowed; writes as the seed says', async (role) => {
      const allowed = writers.includes(role);
      const list = await h.call('GET', path, { role });
      expect(list.status).toBe(200);
      const before = await h.count(d.table);
      const made = await create(role);
      expect({ role, status: made.status }).toEqual({ role, status: allowed ? 201 : 403 });
      expect(await h.count(d.table)).toBe(before + (allowed ? 1 : 0));
      if (!allowed) {
        expect(made.body.error.code).toBe('FORBIDDEN');
        const target = (await create('admin')).body.data.id as string;
        for (const [method, p, body] of [
          ['PATCH', `${path}/${target}`, { row_version: 1, ...d.change }],
          ['POST', `${path}/${target}/deactivate`, { row_version: 1 }],
          ['POST', `${path}/${target}/reactivate`, { row_version: 1 }],
        ] as const) {
          const r = await h.call(method, p, { role, body });
          expect({ role, p, status: r.status }).toEqual({ role, p, status: 403 });
        }
        expect(await versionOf(target)).toBe(1);
      } else {
        expect((await h.call('GET', `${path}/${made.body.data.id}`, { role })).status).toBe(200);
      }
    });

    it('no session gives 401 on every route; a write without the CSRF header is refused', async () => {
      const id = `${d.prefix}-0001`;
      for (const [method, p] of [
        ['GET', path],
        ['GET', `${path}/${id}`],
        ['POST', path],
        ['PATCH', `${path}/${id}`],
        ['POST', `${path}/${id}/deactivate`],
        ['POST', `${path}/${id}/reactivate`],
      ] as const) {
        const r = await h.call(method, p, { body: method === 'GET' ? undefined : {} });
        expect({ method, p, status: r.status }).toEqual({ method, p, status: 401 });
      }
      const before = await h.count(d.table);
      const r = await h.call('POST', path, { role: 'admin', body: d.valid(990), csrf: false });
      expect(r.status).toBe(403);
      expect(await h.count(d.table)).toBe(before);
    });

    it('each write leaves one audit row with the user; a failure on the audit row rolls the change back', async () => {
      const made = await create();
      const id = made.body.data.id as string;
      expect(
        await h.count(
          `audit_log where action = '${d.audit}.CREATED' and record_id = '${id}'
           and entity = '${d.table}' and user_id = '${h.users.admin.id}'`,
        ),
      ).toBe(1);
      const rows = await h.count(d.table);
      const audits = await h.count('audit_log');
      const history = await h.count('record_history');
      const statusHistory = await h.count('status_history');
      const failedCreate = await h.call('POST', path, {
        role: 'admin',
        body: { ...d.valid(980), name: `${PROBE} ${d.route}` },
      });
      expect(failedCreate.status).toBe(500);
      const failedChange = await h.call('POST', `${path}/${id}/deactivate`, {
        role: 'admin',
        body: { row_version: 1, reason: PROBE },
      });
      expect(failedChange.status).toBe(500);
      expect(await h.count(d.table)).toBe(rows);
      expect(await h.count(`${d.table} where id = '${id}' and status = 'active'`)).toBe(1);
      expect(await versionOf(id)).toBe(1);
      expect(await h.count('audit_log')).toBe(audits);
      expect(await h.count('record_history')).toBe(history);
      expect(await h.count('status_history')).toBe(statusHistory);
    });

    it('a stale row_version gives CONFLICT 409 with current; the current version updates', async () => {
      const id = (await create()).body.data.id as string;
      const ok = await h.call('PATCH', `${path}/${id}`, {
        role: 'admin',
        body: { row_version: 1, ...d.change },
      });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({ ...d.change, row_version: 2 });
      expect(
        await h.count(`audit_log where action = '${d.audit}.UPDATED' and record_id = '${id}'`),
      ).toBe(1);
      const stale = await h.call('PATCH', `${path}/${id}`, {
        role: 'admin',
        body: { row_version: 1, ...d.change },
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('CONFLICT');
      expect(Object.keys(stale.body.error.current).sort()).toEqual([
        'row_version',
        'updated_at',
        'updated_by_name',
      ]);
      expect(stale.body.error.current.row_version).toBe(2);
      expect(await versionOf(id)).toBe(2);
    });

    it('an unknown id gives NOT_FOUND 404 on get, update and the status actions', async () => {
      const id = `${d.prefix}-9999`;
      for (const [method, p, body] of [
        ['GET', `${path}/${id}`, undefined],
        ['PATCH', `${path}/${id}`, { row_version: 1, ...d.change }],
        ['POST', `${path}/${id}/deactivate`, { row_version: 1, reason: 'Conformance' }],
        ['POST', `${path}/${id}/reactivate`, { row_version: 1 }],
      ] as const) {
        const r = await h.call(method, p, { role: 'admin', body });
        expect({ method, p, status: r.status, code: r.body?.error?.code }).toEqual({
          method,
          p,
          status: 404,
          code: 'NOT_FOUND',
        });
      }
    });

    it('deactivate and reactivate change the status, filter the list and are audited with the reason', async () => {
      const id = (await create()).body.data.id as string;
      const off = await h.call('POST', `${path}/${id}/deactivate`, {
        role: 'manager',
        body: { row_version: 1, reason: 'Conformance' },
      });
      expect(off.status).toBe(200);
      expect(off.body.data).toMatchObject({ id, status: 'inactive', row_version: 2 });
      const again = await h.call('POST', `${path}/${id}/deactivate`, {
        role: 'manager',
        body: { row_version: 2, reason: 'Conformance' },
      });
      expect(again.body.data).toMatchObject({ status: 'inactive', row_version: 2 });
      const inactive = await h.call('GET', `${path}?status=inactive`, { role: 'officer' });
      expect(inactive.body.data.map((x: { id: string }) => x.id)).toContain(id);
      const active = await h.call('GET', `${path}?status=active`, { role: 'officer' });
      expect(active.body.data.map((x: { id: string }) => x.id)).not.toContain(id);
      const on = await h.call('POST', `${path}/${id}/reactivate`, {
        role: 'senior',
        body: { row_version: 2 },
      });
      expect(on.body.data).toMatchObject({ status: 'active', row_version: 3 });
      expect(
        await h.count(
          `audit_log where record_id = '${id}' and entity = '${d.table}' and
           ((action = '${d.audit}.DEACTIVATED' and reason = 'Conformance') or action = '${d.audit}.REACTIVATED')`,
        ),
      ).toBe(2);
      expect(await h.count(`record_history where record_id = '${id}' and field = 'status'`)).toBe(
        2,
      );
    });

    it('there is no DELETE route', async () => {
      const id = (await create()).body.data.id as string;
      const r = await h.call('DELETE', `${path}/${id}`, { role: 'admin' });
      expect(r.status).toBe(404);
      expect(await h.count(`${d.table} where id = '${id}'`)).toBe(1);
    });
  });
});
