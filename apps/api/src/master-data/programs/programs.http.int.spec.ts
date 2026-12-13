import { startMasterDataHttp, type MasterDataHttp } from '../../test-support/master-data-http.js';

// FS-29 T5: the programs HTTP API (request items 1 and 3) with the training_type lookup check (plan S1).
// The lookup values are synthetic test rows; no seed is built (plan Readiness).
describe('Programs HTTP API (integration, real PostgreSQL)', () => {
  let h: MasterDataHttp;

  beforeAll(async () => {
    h = await startMasterDataHttp();
    await h.db.prisma.$executeRawUnsafe(
      `insert into lookups (id, category, value, label, is_active) values
       ('LKP-0001', 'training_type', 'onboarding', 'Onboarding', true),
       ('LKP-0002', 'training_type', 'retired', 'Retired', false),
       ('LKP-0003', 'location_type', 'refresher', 'Not a training type', true)`,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('Manager creates a program with an active training type; audited PROGRAM.CREATED', async () => {
    const r = await h.call('POST', '/api/v1/programs', {
      role: 'manager',
      body: { name: 'Barista', training_type: 'onboarding', duration_days: 5, has_post_test: true },
    });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      id: 'PRG-0001',
      training_type: 'onboarding',
      duration_days: 5,
      has_post_test: true,
    });
    expect(
      await h.count(
        `audit_log where action = 'PROGRAM.CREATED' and record_id = 'PRG-0001' and entity = 'training_programs'`,
      ),
    ).toBe(1);
  });

  it('an inactive, unknown or other-category training type gives VALIDATION on training_type', async () => {
    for (const t of ['retired', 'nothing', 'refresher']) {
      const r = await h.call('POST', '/api/v1/programs', {
        role: 'admin',
        body: { name: `P ${t}`, training_type: t, duration_days: 5, has_post_test: false },
      });
      expect({ t, status: r.status }).toEqual({ t, status: 400 });
      expect(r.body.error.fields).toEqual([
        { path: 'training_type', code: 'VALUE', message: 'Not an allowed value.' },
      ]);
    }
    expect(await h.count('training_programs')).toBe(1);
  });

  it('update: a bad training type is refused; duration in days is updated', async () => {
    const bad = await h.call('PATCH', '/api/v1/programs/PRG-0001', {
      role: 'admin',
      body: { row_version: 1, training_type: 'retired' },
    });
    expect(bad.status).toBe(400);
    const ok = await h.call('PATCH', '/api/v1/programs/PRG-0001', {
      role: 'admin',
      body: { row_version: 1, duration_days: 10 },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ duration_days: 10, row_version: 2 });
  });
});
