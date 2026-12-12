import 'reflect-metadata';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdCounterRepository } from '../../database/id-counter.repository.js';
import { IdService } from '../../database/id.service.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../../test-support/test-database.js';
import { insertTestUser } from '../../test-support/test-user.js';
import { BrandsRepository } from './brands.repository.js';
import { BrandsService } from './brands.service.js';

// FS-28 T4: BrandsService against a real PostgreSQL: the change, its field history and its audit row
// commit or roll back together.
describe('BrandsService (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let svc: BrandsService;
  const actor = { userId: 'USR-0001', hrEmployeeNo: '900001' };

  const n = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;
  const build = (audit: AuditWriter): BrandsService =>
    new BrandsService(
      new UnitOfWork(db.prisma),
      new BrandsRepository(),
      audit,
      new HistoryWriter(),
      new IdService(new IdCounterRepository()),
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await insertTestUser(db.prisma);
    svc = build(new AuditWriter());
  });
  afterAll(async () => {
    await db.drop();
  });

  it('creates a brand with a BRD id, created_by and one audit row', async () => {
    const b = await svc.create({ code: 'FIG', name: 'Figaro', colour: '#AA0011' }, actor);
    expect(b).toMatchObject({ id: 'BRD-0001', status: 'active', row_version: 1 });
    expect(await n(`brands where id = 'BRD-0001' and created_by = 'USR-0001'`)).toBe(1);
    expect(
      await n(
        `audit_log where record_id = 'BRD-0001' and action = 'MASTER.BRAND.CREATED'
         and entity = 'brands' and user_id = 'USR-0001' and hr_employee_no = '900001'
         and old_value is null and new_value->>'code' = 'FIG'`,
      ),
    ).toBe(1);
  });

  it('updates name and colour with history rows, a version bump and an audit row with old and new', async () => {
    const b = await svc.update('BRD-0001', { row_version: 1, name: 'Figaro Coffee' }, actor);
    expect(b).toMatchObject({ name: 'Figaro Coffee', row_version: 2, colour: '#AA0011' });
    expect(await n(`record_history where record_id = 'BRD-0001' and field = 'name'`)).toBe(1);
    expect(await n(`record_history where record_id = 'BRD-0001' and field = 'colour'`)).toBe(0);
    expect(
      await n(
        `audit_log where record_id = 'BRD-0001' and action = 'MASTER.BRAND.UPDATED'
         and old_value->>'name' = 'Figaro' and new_value->>'name' = 'Figaro Coffee'`,
      ),
    ).toBe(1);
  });

  it('a stale row_version gives CONFLICT and changes nothing', async () => {
    const audits = await n('audit_log');
    await expect(
      svc.update('BRD-0001', { row_version: 1, name: 'Stale' }, actor),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { current: { row_version: 2 } } });
    expect((await svc.get('BRD-0001')).name).toBe('Figaro Coffee');
    expect(await n('audit_log')).toBe(audits);
  });

  it('deactivates with a reason and reactivates, each with status history and an audit row', async () => {
    const off = await svc.deactivate('BRD-0001', { row_version: 2, reason: 'Rebrand' }, actor);
    expect(off).toMatchObject({ status: 'inactive', row_version: 3 });
    expect(
      await n(
        `audit_log where record_id = 'BRD-0001' and action = 'MASTER.BRAND.DEACTIVATED' and reason = 'Rebrand'`,
      ),
    ).toBe(1);
    const on = await svc.reactivate('BRD-0001', { row_version: 3 }, actor);
    expect(on).toMatchObject({ status: 'active', row_version: 4 });
    expect(
      await n(`audit_log where record_id = 'BRD-0001' and action = 'MASTER.BRAND.REACTIVATED'`),
    ).toBe(1);
    expect(await n(`record_history where record_id = 'BRD-0001' and field = 'status'`)).toBe(2);
  });

  it('a duplicate code or active name gives VALIDATION; an inactive name is free until reactivation', async () => {
    await expect(svc.create({ code: 'FIG', name: 'Other' }, actor)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.create({ code: 'OTH', name: 'Figaro Coffee' }, actor)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await svc.deactivate('BRD-0001', { row_version: 4 }, actor);
    const twin = await svc.create({ code: 'FC2', name: 'Figaro Coffee' }, actor);
    expect(twin.status).toBe('active');
    await expect(svc.reactivate('BRD-0001', { row_version: 5 }, actor)).rejects.toMatchObject({
      code: 'VALIDATION',
      details: { fields: [{ path: 'name', code: 'VALUE' }] },
    });
  });

  it('a failure after the change rolls back the row, the history and the audit together', async () => {
    const created = await svc.create({ code: 'RB', name: 'Rollback' }, actor);
    const failing = new AuditWriter();
    failing.write = async (): Promise<void> => {
      throw new Error('forced');
    };
    const broken = build(failing);
    const hist = await n('record_history');
    const audits = await n('audit_log');
    await expect(
      broken.update(created.id, { row_version: 1, name: 'Changed' }, actor),
    ).rejects.toThrow('forced');
    await expect(broken.deactivate(created.id, { row_version: 1 }, actor)).rejects.toThrow(
      'forced',
    );
    await expect(broken.create({ code: 'RB2', name: 'Never' }, actor)).rejects.toThrow('forced');
    expect(await svc.get(created.id)).toMatchObject({
      name: 'Rollback',
      status: 'active',
      row_version: 1,
    });
    expect(await n(`brands where code = 'RB2'`)).toBe(0);
    expect(await n('record_history')).toBe(hist);
    expect(await n('audit_log')).toBe(audits);
  });
});
