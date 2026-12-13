import { startMasterDataHttp, type MasterDataHttp } from '../../test-support/master-data-http.js';

// FS-29 T3: the positions HTTP API (request items 1 and 3). Role-by-role checks are in the conformance test.
describe('Positions HTTP API (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;

  beforeAll(async () => {
    h = await startMasterDataHttp();
  });
  afterAll(async () => {
    await h.close();
  });

  it('Admin creates a position; the DTO carries level and requires_ho_techval; audited', async () => {
    const r = await h.call('POST', '/api/v1/positions', {
      role: 'admin',
      body: { name: 'Store Manager', level: 'manager', requires_ho_techval: true },
    });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      id: 'POS-0001',
      name: 'Store Manager',
      level: 'manager',
      requires_ho_techval: true,
      status: 'active',
      row_version: 1,
    });
    expect(
      await h.count(
        `audit_log where action = 'MASTER.POSITION.CREATED' and record_id = 'POS-0001'`,
      ),
    ).toBe(1);
  });

  it('validation: missing flag, bad level, unknown field give VALIDATION 400 with fields', async () => {
    const cases: [unknown, string[]][] = [
      [{ name: 'Cook', level: 'staff' }, ['requires_ho_techval:REQUIRED']],
      [{ name: 'Cook', level: 'chef', requires_ho_techval: false }, ['level:ENUM']],
      [
        { name: 'Cook', level: 'staff', requires_ho_techval: false, code: 'C' },
        ['code:UNKNOWN_FIELD'],
      ],
    ];
    for (const [body, want] of cases) {
      const r = await h.call('POST', '/api/v1/positions', { role: 'admin', body });
      expect({ body, status: r.status }).toEqual({ body, status: 400 });
      expect(
        r.body.error.fields.map((x: { path: string; code: string }) => `${x.path}:${x.code}`),
      ).toEqual(want);
    }
  });

  it('Manager updates the level; Supervisor reads it but cannot write', async () => {
    const u = await h.call('PATCH', '/api/v1/positions/POS-0001', {
      role: 'manager',
      body: { row_version: 1, level: 'staff' },
    });
    expect(u.status).toBe(200);
    expect(u.body.data).toMatchObject({ level: 'staff', row_version: 2 });
    const g = await h.call('GET', '/api/v1/positions/POS-0001', { role: 'supervisor' });
    expect(g.body.data.level).toBe('staff');
    const w = await h.call('PATCH', '/api/v1/positions/POS-0001', {
      role: 'supervisor',
      body: { row_version: 2, level: 'manager' },
    });
    expect(w.status).toBe(403);
  });
});
