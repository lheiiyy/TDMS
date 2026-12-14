import { startMasterDataHttp, type MasterDataHttp } from '../../test-support/master-data-http.js';

// FS-29 T9: the locations HTTP API (request items 1 to 4): lookups, brand and region checks, dates,
// the name unique inside a brand, and WF-011 (reason required, status_history row, audit). The lookup,
// brand and region rows are synthetic test rows; no seed is built (plan Readiness).
describe('Locations HTTP API (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;
  const body = (over: Record<string, unknown> = {}) => ({
    location_type: 'Store',
    name: 'Store One',
    brand_id: 'BRD-0001',
    ...over,
  });

  beforeAll(async () => {
    h = await startMasterDataHttp();
    await h.db.prisma.$executeRawUnsafe(
      `insert into lookups (id, category, value, label, is_active) values
       ('LKP-0001', 'location_type', 'Store', 'Store', true),
       ('LKP-0002', 'location_type', 'Warehouse', 'Warehouse', false),
       ('LKP-0003', 'visit_frequency', 'Monthly', 'Monthly', true),
       ('LKP-0004', 'training_type', 'Refresher', 'Not a location type', true)`,
    );
    await h.db.prisma.$executeRawUnsafe(
      `insert into brands (id, code, name, status) values
       ('BRD-0001', 'AA', 'Brand A', 'active'), ('BRD-0002', 'BB', 'Brand B', 'active'),
       ('BRD-0003', 'CC', 'Brand C', 'inactive')`,
    );
    await h.db.prisma.$executeRawUnsafe(
      `insert into regions (id, name) values ('REG-0001', 'North')`,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('Manager creates a location; dates are yyyy-mm-dd; audited LOCATION.CREATED', async () => {
    const r = await h.call('POST', '/api/v1/locations', {
      role: 'manager',
      body: body({
        region_id: 'REG-0001',
        date_opened: '2026-01-05',
        visit_frequency: 'Monthly',
        ownership_type: 'Franchise',
        address: '1 Test Street',
      }),
    });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      id: 'LOC-0001',
      location_type: 'Store',
      brand_id: 'BRD-0001',
      region_id: 'REG-0001',
      date_opened: '2026-01-05',
      date_closed: null,
      status: 'active',
      row_version: 1,
    });
    expect(
      await h.count(`audit_log where action = 'LOCATION.CREATED' and record_id = 'LOC-0001'`),
    ).toBe(1);
    const one = await h.call('GET', '/api/v1/locations/LOC-0001', { role: 'officer' });
    expect(one.body.data.date_opened).toBe('2026-01-05');
  });

  it('a bad lookup value, brand or region gives VALIDATION on that field; nothing is written', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ location_type: 'Warehouse' }, 'location_type'],
      [{ location_type: 'Refresher' }, 'location_type'],
      [{ visit_frequency: 'Daily' }, 'visit_frequency'],
      [{ brand_id: 'BRD-0003' }, 'brand_id'],
      [{ brand_id: 'BRD-0009' }, 'brand_id'],
      [{ region_id: 'REG-0009' }, 'region_id'],
    ];
    for (const [over, path] of cases) {
      const r = await h.call('POST', '/api/v1/locations', {
        role: 'admin',
        body: body({ name: `Other ${path}`, ...over }),
      });
      expect({ path, status: r.status, fields: r.body.error.fields }).toEqual({
        path,
        status: 400,
        fields: [{ path, code: 'VALUE', message: 'Not an allowed value.' }],
      });
    }
    expect(await h.count('locations')).toBe(1);
  });

  it('the name is unique among the active locations of one brand, without regard to case', async () => {
    const dup = await h.call('POST', '/api/v1/locations', {
      role: 'admin',
      body: body({ name: '  STORE one ' }),
    });
    expect(dup.status).toBe(400);
    expect(dup.body.error.fields[0]).toMatchObject({ path: 'name', code: 'VALUE' });
    const other = await h.call('POST', '/api/v1/locations', {
      role: 'admin',
      body: body({ brand_id: 'BRD-0002' }),
    });
    expect(other.status).toBe(201);
    // Moving it to brand A would collide with the active Store One of brand A.
    const move = await h.call('PATCH', `/api/v1/locations/${other.body.data.id}`, {
      role: 'admin',
      body: { row_version: 1, brand_id: 'BRD-0001' },
    });
    expect(move.status).toBe(400);
    expect(move.body.error.fields[0]).toMatchObject({ path: 'name' });
  });

  it('dates: closing before opening is refused on create and on update; a valid update is versioned', async () => {
    const c = await h.call('POST', '/api/v1/locations', {
      role: 'admin',
      body: body({ name: 'Dated', date_opened: '2026-05-01', date_closed: '2026-04-30' }),
    });
    expect(c.body.error.fields).toEqual([
      { path: 'date_closed', code: 'RANGE', message: 'Out of range.' },
    ]);
    const bad = await h.call('PATCH', '/api/v1/locations/LOC-0001', {
      role: 'admin',
      body: { row_version: 1, date_closed: '2026-01-01' },
    });
    expect(bad.status).toBe(400);
    const ok = await h.call('PATCH', '/api/v1/locations/LOC-0001', {
      role: 'admin',
      body: { row_version: 1, date_closed: '2026-12-31', region_id: null },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({
      date_closed: '2026-12-31',
      region_id: null,
      row_version: 2,
    });
  });

  it('WF-011: deactivate needs a reason; the effective date defaults to today; status_history and audit', async () => {
    const noReason = await h.call('POST', '/api/v1/locations/LOC-0001/deactivate', {
      role: 'manager',
      body: { row_version: 2 },
    });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.fields[0]).toMatchObject({ path: 'reason', code: 'REQUIRED' });
    expect(await h.count(`status_history where record_id = 'LOC-0001'`)).toBe(0);

    const off = await h.call('POST', '/api/v1/locations/LOC-0001/deactivate', {
      role: 'manager',
      body: { row_version: 2, reason: 'Store closed' },
    });
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ status: 'inactive', row_version: 3 });
    const rows = await h.db.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `select entity, from_status, to_status, to_char(effective_date, 'YYYY-MM-DD') as d, remark, user_id
       from status_history where record_id = 'LOC-0001'`,
    );
    expect(rows).toEqual([
      {
        entity: 'locations',
        from_status: 'active',
        to_status: 'inactive',
        d: '2026-12-20',
        remark: 'Store closed',
        user_id: h.users.manager.id,
      },
    ]);
    expect(
      await h.count(
        `audit_log where action = 'LOCATION.DEACTIVATED' and record_id = 'LOC-0001' and reason = 'Store closed'`,
      ),
    ).toBe(1);

    const on = await h.call('POST', '/api/v1/locations/LOC-0001/reactivate', {
      role: 'senior',
      body: { row_version: 3 },
    });
    expect(on.body.data).toMatchObject({ status: 'active', row_version: 4 });
    expect(await h.count(`status_history where record_id = 'LOC-0001'`)).toBe(2);
  });

  it('an explicit effective date is stored; a bad one is refused', async () => {
    const bad = await h.call('POST', '/api/v1/locations/LOC-0001/deactivate', {
      role: 'admin',
      body: { row_version: 4, reason: 'x', effective_date: '2026-13-01' },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields[0]).toMatchObject({ path: 'effective_date', code: 'FORMAT' });
    const ok = await h.call('POST', '/api/v1/locations/LOC-0001/deactivate', {
      role: 'admin',
      body: { row_version: 4, reason: 'Lease ended', effective_date: '2027-01-31' },
    });
    expect(ok.status).toBe(200);
    expect(
      await h.count(
        `status_history where record_id = 'LOC-0001' and effective_date = '2027-01-31'`,
      ),
    ).toBe(1);
  });
});
