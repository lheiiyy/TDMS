import { startMasterDataHttp, type MasterDataHttp } from '../../test-support/master-data-http.js';

// FS-29 T4: the stations HTTP API (request items 1 and 3) and the validity_months rule (plan S1).
describe('Stations HTTP API (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;

  beforeAll(async () => {
    h = await startMasterDataHttp();
  });
  afterAll(async () => {
    await h.close();
  });

  it('Senior creates a station with a certificate valid 12 months; audited', async () => {
    const r = await h.call('POST', '/api/v1/stations', {
      role: 'senior',
      body: { name: 'Grill', certification_required: true, validity_months: 12 },
    });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      id: 'STN-0001',
      certification_required: true,
      validity_months: 12,
    });
    expect(
      await h.count(`audit_log where action = 'MASTER.STATION.CREATED' and record_id = 'STN-0001'`),
    ).toBe(1);
  });

  it('the validity rule gives VALIDATION on validity_months on create and on update; nothing changes', async () => {
    const c = await h.call('POST', '/api/v1/stations', {
      role: 'admin',
      body: { name: 'Bar', certification_required: true },
    });
    expect(c.status).toBe(400);
    expect(c.body.error.fields[0]).toMatchObject({ path: 'validity_months', code: 'REQUIRED' });
    const range = await h.call('POST', '/api/v1/stations', {
      role: 'admin',
      body: { name: 'Bar', certification_required: true, validity_months: 121 },
    });
    expect(range.body.error.fields[0]).toMatchObject({ path: 'validity_months', code: 'RANGE' });
    const u = await h.call('PATCH', '/api/v1/stations/STN-0001', {
      role: 'admin',
      body: { row_version: 1, certification_required: false },
    });
    expect(u.status).toBe(400);
    expect(u.body.error.fields[0]).toMatchObject({ path: 'validity_months', code: 'VALUE' });
    const ok = await h.call('PATCH', '/api/v1/stations/STN-0001', {
      role: 'admin',
      body: { row_version: 1, certification_required: false, validity_months: null },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ validity_months: null, row_version: 2 });
  });
});
