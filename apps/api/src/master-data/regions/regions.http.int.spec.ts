import { startMasterDataHttp, type MasterDataHttp } from '../../test-support/master-data-http.js';

// FS-29 T2: the regions HTTP API (request items 1 and 3). The role-by-role checks shared with every entity
// are in master-data.conformance.int.spec.ts; this spec covers the region flow end to end.
describe('Regions HTTP API (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;

  beforeAll(async () => {
    h = await startMasterDataHttp();
  });
  afterAll(async () => {
    await h.close();
  });

  it('Manager creates a region: 201, the envelope, the trimmed name and one audit row with the user', async () => {
    const r = await h.call('POST', '/api/v1/regions', {
      role: 'manager',
      body: { name: '  North Luzon ' },
    });
    expect(r.status).toBe(201);
    expect(r.body.ok).toBe(true);
    expect(r.body.data).toMatchObject({
      id: 'REG-0001',
      name: 'North Luzon',
      status: 'active',
      row_version: 1,
      updated_by_name: 'Synthetic manager',
    });
    expect(r.body.meta).toMatchObject({ server_date: '2026-12-20', api_version: 1 });
    expect(
      await h.count(
        `audit_log where action = 'MASTER.REGION.CREATED' and record_id = 'REG-0001'
         and entity = 'regions' and user_id = '${h.users.manager.id}'`,
      ),
    ).toBe(1);
  });

  it('a duplicate active name in another case gives VALIDATION on name', async () => {
    const r = await h.call('POST', '/api/v1/regions', {
      role: 'admin',
      body: { name: 'NORTH LUZON' },
    });
    expect(r.status).toBe(400);
    expect(r.body.error.fields).toEqual([
      { path: 'name', code: 'VALUE', message: 'Already in use.' },
    ]);
  });

  it('Officer lists and gets; Officer cannot write (FORBIDDEN)', async () => {
    const list = await h.call('GET', '/api/v1/regions', { role: 'officer' });
    expect(list.status).toBe(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual(['REG-0001']);
    expect(list.body.meta.page).toMatchObject({ mode: 'cursor', has_more: false });
    expect((await h.call('GET', '/api/v1/regions/REG-0001', { role: 'officer' })).status).toBe(200);
    const w = await h.call('POST', '/api/v1/regions', { role: 'officer', body: { name: 'X' } });
    expect(w.status).toBe(403);
  });

  it('Senior renames, then deactivates and Admin reactivates, with history and audit', async () => {
    const u = await h.call('PATCH', '/api/v1/regions/REG-0001', {
      role: 'senior',
      body: { row_version: 1, name: 'Northern Luzon' },
    });
    expect(u.status).toBe(200);
    expect(u.body.data).toMatchObject({ name: 'Northern Luzon', row_version: 2 });
    const off = await h.call('POST', '/api/v1/regions/REG-0001/deactivate', {
      role: 'senior',
      body: { row_version: 2, reason: 'Merged' },
    });
    expect(off.body.data).toMatchObject({ status: 'inactive', row_version: 3 });
    const on = await h.call('POST', '/api/v1/regions/REG-0001/reactivate', {
      role: 'admin',
      body: { row_version: 3 },
    });
    expect(on.body.data).toMatchObject({ status: 'active', row_version: 4 });
    expect(
      await h.count(`record_history where record_id = 'REG-0001' and entity = 'regions'`),
    ).toBe(3);
    expect(
      await h.count(
        `audit_log where record_id = 'REG-0001' and action in
         ('MASTER.REGION.UPDATED', 'MASTER.REGION.DEACTIVATED', 'MASTER.REGION.REACTIVATED')`,
      ),
    ).toBe(3);
  });

  it('a region carries no code: a code field is refused', async () => {
    const r = await h.call('POST', '/api/v1/regions', {
      role: 'admin',
      body: { name: 'Visayas', code: 'VIS' },
    });
    expect(r.status).toBe(400);
    expect(r.body.error.fields[0]).toMatchObject({ path: 'code', code: 'UNKNOWN_FIELD' });
  });
});
