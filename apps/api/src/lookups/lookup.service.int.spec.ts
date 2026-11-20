import 'reflect-metadata';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';
import { LookupReferenceCheck, NotReferencedCheck } from './lookup-reference-check.port.js';
import { LookupService } from './lookup.service.js';
import { LookupsRepository } from './lookups.repository.js';

class StubCheck extends LookupReferenceCheck {
  referenced = new Set<string>();
  async isReferenced(_tx: unknown, id: string): Promise<boolean> {
    return this.referenced.has(id);
  }
}

describe('LookupService (integration, real PostgreSQL; FS-11 PR 1)', () => {
  let db: TestDatabase;
  let svc: LookupService;
  let stub: StubCheck;
  let audit: AuditWriter;

  const n = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;

  const build = (refs: LookupReferenceCheck, a: AuditWriter): LookupService =>
    new LookupService(
      new UnitOfWork(db.prisma),
      new LookupsRepository(),
      refs,
      a,
      new HistoryWriter(),
      new IdService(new IdCounterRepository()),
    );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await insertTestUser(db.prisma);
    stub = new StubCheck();
    audit = new AuditWriter();
    svc = build(stub, audit);
    await db.prisma.$executeRawUnsafe(
      `insert into lookups (id, category, value, label, is_system) values
       ('LKP-9001','location_type','Store','Store',true)`,
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('adds an item with its audit row and lists it by category', async () => {
    const before = await n('audit_log');
    const a = await svc.add({
      category: 'visit_purpose',
      value: 'A',
      label: 'Alpha',
      sortOrder: 2,
    });
    await svc.add({ category: 'visit_purpose', value: 'B', label: 'Beta', sortOrder: 1 });
    expect(a).toMatchObject({ is_system: false, is_active: true, row_version: 1 });
    expect(await n('audit_log')).toBe(before + 2);
    expect((await svc.list('visit_purpose')).map((r) => r.value)).toEqual(['B', 'A']);
  });

  it('refuses a duplicate value in the same category', async () => {
    await expect(
      svc.add({ category: 'visit_purpose', value: 'A', label: 'Again' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses a blank label and a sort order outside the 32-bit range', async () => {
    await expect(
      svc.add({ category: 'visit_purpose', value: 'Z', label: '   ' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      svc.add({ category: 'visit_purpose', value: 'Z', label: 'Z', sortOrder: 2147483648 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    const row = (await svc.list('visit_purpose'))[0]!;
    await expect(
      svc.edit({ id: row.id, rowVersion: row.row_version, sortOrder: 2 ** 40 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('edits label and sort order, with history rows and a version bump (acceptance 2)', async () => {
    const row = (await svc.list('visit_purpose')).find((r) => r.value === 'A')!;
    const saved = await svc.edit({ id: row.id, rowVersion: row.row_version, label: 'Alpha 2' });
    expect(saved).toMatchObject({ label: 'Alpha 2', row_version: 2 });
    expect(await n(`record_history where record_id = '${row.id}' and field = 'label'`)).toBe(1);
  });

  it('a stale row_version gives CONFLICT and changes nothing', async () => {
    const row = (await svc.list('visit_purpose')).find((r) => r.value === 'A')!;
    await expect(svc.edit({ id: row.id, rowVersion: 1, label: 'Stale' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await svc.list('visit_purpose')).find((r) => r.value === 'A')!.label).toBe('Alpha 2');
  });

  it('a system item cannot be edited, deactivated or deleted (acceptance 1)', async () => {
    const ref = { id: 'LKP-9001', rowVersion: 1 };
    await expect(svc.edit({ ...ref, label: 'X' })).rejects.toMatchObject({ code: 'LOCKED' });
    await expect(svc.deactivate(ref)).rejects.toMatchObject({ code: 'LOCKED' });
    await expect(svc.delete(ref)).rejects.toMatchObject({ code: 'LOCKED' });
    expect(await n(`lookups where id = 'LKP-9001' and is_system and is_active`)).toBe(1);
  });

  it('a referenced item cannot be deleted but can be deactivated (acceptance 2)', async () => {
    const row = await svc.add({ category: 'ref_test', value: 'R', label: 'Ref' });
    stub.referenced.add(row.id);
    await expect(svc.delete({ id: row.id, rowVersion: 1 })).rejects.toMatchObject({
      code: 'BLOCKED_BY_RULE',
    });
    expect(await n(`lookups where id = '${row.id}'`)).toBe(1);
    const off = await svc.deactivate({ id: row.id, rowVersion: 1 });
    expect(off.is_active).toBe(false);
    expect(await svc.list('ref_test')).toEqual([]);
    expect(await svc.list('ref_test', false)).toHaveLength(1);
  });

  it('deletes an unreferenced item, keeping the full old row in history and an audit row', async () => {
    const row = await svc.add({ category: 'del_test', value: 'D', label: 'Del' });
    await svc.delete({ id: row.id, rowVersion: 1, userId: 'USR-0001' });
    expect(await n(`lookups where id = '${row.id}'`)).toBe(0);
    const h = await db.prisma.$queryRawUnsafe<{ old_value: Record<string, unknown> }[]>(
      `select old_value from record_history where record_id = '${row.id}' and field = 'deleted_row'`,
    );
    expect(h[0]!.old_value.label).toBe('Del');
    for (const c of ['created_at', 'created_by', 'updated_at', 'updated_by', 'legacy_ref'])
      expect(h[0]!.old_value).toHaveProperty(c);
    expect(await n(`audit_log where record_id = '${row.id}' and action = 'LOOKUP.DELETED'`)).toBe(
      1,
    );
  });

  it('a failure after the change rolls back the row, the audit and the history together', async () => {
    const row = await svc.add({ category: 'rb_test', value: 'X', label: 'Keep' });
    const failing = new AuditWriter();
    failing.write = async (): Promise<void> => {
      throw new Error('forced');
    };
    const broken = build(new NotReferencedCheck(), failing);
    const hist = await n('record_history');
    await expect(broken.edit({ id: row.id, rowVersion: 1, label: 'Changed' })).rejects.toThrow(
      'forced',
    );
    await expect(broken.delete({ id: row.id, rowVersion: 1 })).rejects.toThrow('forced');
    expect((await svc.list('rb_test'))[0]).toMatchObject({ label: 'Keep', row_version: 1 });
    expect(await n('record_history')).toBe(hist);
  });
});
