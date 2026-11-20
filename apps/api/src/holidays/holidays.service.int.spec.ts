import 'reflect-metadata';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';
import { HolidaysRepository } from './holidays.repository.js';
import { HolidayService } from './holidays.service.js';

describe('HolidayService (integration, real PostgreSQL; FS-11 PR 2)', () => {
  let db: TestDatabase;
  let svc: HolidayService;

  const n = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  const build = (a: AuditWriter): HolidayService =>
    new HolidayService(
      new UnitOfWork(db.prisma),
      new HolidaysRepository(),
      a,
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

  it('adds a holiday with its audit row; the date comes back as text', async () => {
    const before = await n('audit_log');
    const h = await svc.add({ date: '2026-12-25', name: 'Christmas Day' });
    expect(h).toMatchObject({
      date: '2026-12-25',
      name: 'Christmas Day',
      scope: null,
      is_active: true,
      row_version: 1,
    });
    expect(h.id).toMatch(/^HOL-[0-9]{6}$/);
    expect(await n('audit_log')).toBe(before + 1);
  });

  it('refuses a second holiday for the same date and scope, null and non-null (acceptance 3)', async () => {
    await expect(svc.add({ date: '2026-12-25', name: 'Again' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await svc.add({ date: '2026-12-26', name: 'Local day', scope: 'NCR' });
    await expect(
      svc.add({ date: '2026-12-26', name: 'Local again', scope: 'NCR' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    // a different scope on the same date is allowed
    const other = await svc.add({ date: '2026-12-26', name: 'Nationwide day' });
    expect(other.scope).toBeNull();
    expect(await n(`holidays where date = '2026-12-26'`)).toBe(2);
  });

  it('a deactivated date still blocks a duplicate', async () => {
    const h = await svc.add({ date: '2026-12-30', name: 'Rizal Day' });
    await svc.deactivate({ id: h.id, rowVersion: 1 });
    await expect(svc.add({ date: '2026-12-30', name: 'Rizal Day 2' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('refuses a bad date, a blank name and an empty scope', async () => {
    await expect(svc.add({ date: '2026-02-30', name: 'X' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.add({ date: '2026-01-01', name: '   ' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(svc.add({ date: '2026-01-01', name: 'X', scope: '' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('renames only the name, with a history row and a version bump; date and scope stay', async () => {
    const h = (await svc.list()).find((r) => r.date === '2026-12-25')!;
    const saved = await svc.rename({ id: h.id, rowVersion: h.row_version, name: 'Christmas' });
    expect(saved).toMatchObject({
      name: 'Christmas',
      date: '2026-12-25',
      scope: null,
      row_version: 2,
    });
    expect(await n(`record_history where record_id = '${h.id}' and field = 'name'`)).toBe(1);
    expect(await n(`audit_log where record_id = '${h.id}' and action = 'HOLIDAY.RENAMED'`)).toBe(1);
  });

  it('a stale row_version gives CONFLICT and changes nothing', async () => {
    const h = (await svc.list()).find((r) => r.date === '2026-12-25')!;
    await expect(svc.rename({ id: h.id, rowVersion: 1, name: 'Stale' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await svc.list()).find((r) => r.id === h.id)!.name).toBe('Christmas');
  });

  it('deactivate keeps the holiday in the list with is_active false and writes history (acceptance 3)', async () => {
    const h = await svc.add({ date: '2027-01-01', name: 'New Year' });
    const off = await svc.deactivate({ id: h.id, rowVersion: 1 });
    expect(off.is_active).toBe(false);
    expect((await svc.list({ activeOnly: true })).some((r) => r.id === h.id)).toBe(false);
    const all = await svc.list();
    expect(all.find((r) => r.id === h.id)).toMatchObject({ is_active: false });
    expect(await n(`record_history where record_id = '${h.id}' and field = 'is_active'`)).toBe(1);
    expect(
      await n(`audit_log where record_id = '${h.id}' and action = 'HOLIDAY.DEACTIVATED'`),
    ).toBe(1);
  });

  it('lists by date, within a range', async () => {
    const dates = (await svc.list({ from: '2026-12-26', to: '2026-12-30' })).map((r) => r.date);
    expect(dates).toEqual(['2026-12-26', '2026-12-26', '2026-12-30']);
    await expect(svc.list({ from: '2026-13-01' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('a missing id gives NOT_FOUND', async () => {
    await expect(svc.rename({ id: 'HOL-999999', rowVersion: 1, name: 'X' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('deletes a holiday, keeping the full old row in history and an audit row', async () => {
    const h = await svc.add({ date: '2027-02-25', name: 'EDSA', scope: 'NCR' });
    await svc.delete({ id: h.id, rowVersion: 1, userId: 'USR-0001' });
    expect(await n(`holidays where id = '${h.id}'`)).toBe(0);
    const r = await db.prisma.$queryRawUnsafe<{ old_value: Record<string, unknown> }[]>(
      `select old_value from record_history where record_id = '${h.id}' and field = 'deleted_row'`,
    );
    expect(r[0]!.old_value).toMatchObject({ name: 'EDSA', date: '2027-02-25', scope: 'NCR' });
    for (const c of ['created_at', 'created_by', 'updated_at', 'updated_by', 'legacy_ref'])
      expect(r[0]!.old_value).toHaveProperty(c);
    expect(await n(`audit_log where record_id = '${h.id}' and action = 'HOLIDAY.DELETED'`)).toBe(1);
  });

  it('a failure after the change rolls back the row, the audit and the history together', async () => {
    const h = await svc.add({ date: '2027-03-01', name: 'Keep' });
    const failing = new AuditWriter();
    failing.write = async (): Promise<void> => {
      throw new Error('forced');
    };
    const broken = build(failing);
    const hist = await n('record_history');
    await expect(broken.rename({ id: h.id, rowVersion: 1, name: 'Changed' })).rejects.toThrow(
      'forced',
    );
    await expect(broken.delete({ id: h.id, rowVersion: 1 })).rejects.toThrow('forced');
    await expect(broken.add({ date: '2027-03-02', name: 'New' })).rejects.toThrow('forced');
    expect(await n(`holidays where date = '2027-03-02'`)).toBe(0);
    expect((await svc.list()).find((r) => r.id === h.id)).toMatchObject({
      name: 'Keep',
      row_version: 1,
    });
    expect(await n('record_history')).toBe(hist);
  });

  it('the delete snapshot holds every column of the table', async () => {
    const h = await svc.add({ date: '2027-04-09', name: 'Valor' });
    await svc.delete({ id: h.id, rowVersion: 1 });
    const cols = await db.prisma.$queryRawUnsafe<{ column_name: string }[]>(
      `select column_name from information_schema.columns where table_name = 'holidays'`,
    );
    const r = await db.prisma.$queryRawUnsafe<{ old_value: Record<string, unknown> }[]>(
      `select old_value from record_history where record_id = '${h.id}' and field = 'deleted_row'`,
    );
    expect(Object.keys(r[0]!.old_value).sort()).toEqual(cols.map((c) => c.column_name).sort());
    expect(r[0]!.old_value.date).toBe('2027-04-09');
  });

  it('renaming to the same name changes nothing (no version, audit or history)', async () => {
    const h = await svc.add({ date: '2027-04-10', name: 'Same' });
    const audits = await n(`audit_log where record_id = '${h.id}'`);
    const saved = await svc.rename({ id: h.id, rowVersion: 1, name: 'Same' });
    expect(saved.row_version).toBe(1);
    expect(await n(`audit_log where record_id = '${h.id}'`)).toBe(audits);
  });

  it('refuses a bad id and a rowVersion above int32 with VALIDATION', async () => {
    await expect(svc.deactivate({ id: 'bad', rowVersion: 1 })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      svc.deactivate({ id: 'HOL-000001', rowVersion: 2147483648 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('an inactive holiday blocks a duplicate with a non-null scope', async () => {
    const h = await svc.add({ date: '2027-04-11', name: 'Local', scope: 'CEBU' });
    await svc.deactivate({ id: h.id, rowVersion: 1 });
    await expect(
      svc.add({ date: '2027-04-11', name: 'Local 2', scope: 'CEBU' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('limits the name to 200 characters', async () => {
    await svc.add({ date: '2027-04-12', name: 'x'.repeat(200) });
    await expect(svc.add({ date: '2027-04-13', name: 'x'.repeat(201) })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('refuses a list range where from is after to', async () => {
    await expect(svc.list({ from: '2027-05-01', to: '2027-04-01' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});
