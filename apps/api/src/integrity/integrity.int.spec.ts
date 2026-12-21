import 'reflect-metadata';
import { backupRules } from '@tdms/shared';
import { FakeFileStore } from '../files/fake.file-store.js';
import { backupKit, seedRows, setRetention } from '../test-support/backup-kit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { IntegrityRepository } from './integrity.repository.js';
import { IntegrityService } from './integrity.service.js';

let db: TestDatabase;
beforeAll(async () => {
  db = await setUpTestDatabase();
});
afterAll(async () => db.drop());

const q = async <T>(sql: string): Promise<T[]> => db.prisma.$queryRawUnsafe<T[]>(sql);
/** Runs statements with the foreign keys and triggers off (superuser), to plant a defect the database normally refuses. */
async function plant(...statements: string[]): Promise<void> {
  await db.prisma.$transaction([
    db.prisma.$executeRawUnsafe('set local session_replication_role = replica'),
    ...statements.map((s) => db.prisma.$executeRawUnsafe(s)),
  ]);
}

function service(store: FakeFileStore) {
  const kit = backupKit(db, store);
  return {
    kit,
    svc: new IntegrityService(
      kit.uow,
      new IntegrityRepository(),
      store,
      kit.clock,
      kit.audit,
      kit.ids,
    ),
  };
}

describe('IntegrityService (FS-26 request item 4)', () => {
  it('a clean database gives an empty report, and the run only adds its own audit row', async () => {
    await seedRows(db);
    const store = new FakeFileStore();
    const { svc } = service(store);
    const before = {
      brands: await q('select * from brands order by id'),
      regions: await q('select * from regions order by id'),
    };
    const report = await svc.run(null);
    expect(report.ok).toBe(true);
    for (const c of Object.values(report.checks))
      expect(c).toEqual({ count: 0, entries: [], truncated: false });
    expect(report.backups_checked).toBe(0);
    expect(await q('select * from brands order by id')).toEqual(before.brands);
    expect(await q('select * from regions order by id')).toEqual(before.regions);
    expect(await q(`select 1 from audit_log where action = 'INTEGRITY.RUN'`)).toHaveLength(1);
  });

  it('a planted orphan foreign reference and a planted orphan polymorphic reference are reported', async () => {
    await plant(
      `insert into brands (id, code, name, created_by) values ('BRD-0099','ZZ','Orphan','USR-NOPE')`,
      `insert into email_log (id, to_user_id, template, record_type, record_id, provider, result)
         values ('EML-000001','USR-GONE','t','password_resets','PWR-NOPE','fake','Sent')`,
    );
    const { svc } = service(new FakeFileStore());
    const report = await svc.run(null);
    const refs = report.checks.orphan_references.entries.map((e) => e.ref);
    expect(report.ok).toBe(false);
    expect(refs).toContain('brands BRD-0099');
    expect(refs.filter((r) => r === 'email_log EML-000001').length).toBe(2); // the user FK and the record reference
    expect(report.checks.orphan_references.count).toBe(3);
    // clean up so the next tests start from the same state
    await plant(`delete from brands where id = 'BRD-0099'`, `delete from email_log`);
  });

  it('a broken status history chain is reported', async () => {
    await plant(
      `insert into status_history (id, entity, record_id, from_status, to_status, effective_date) values
        ('HIS-00000001','brands','BRD-0001',null,'active','2026-12-01'),
        ('HIS-00000002','brands','BRD-0001','draft','inactive','2026-12-02'),
        ('HIS-00000003','brands','BRD-0002',null,'active','2026-12-01')`,
    );
    const { svc } = service(new FakeFileStore());
    const report = await svc.run(null);
    expect(report.checks.history_chains.entries.map((e) => e.ref)).toEqual(['HIS-00000002']);
    // the records have no audit row either, which is a separate audit gap finding
    expect(report.checks.audit_gaps.entries.map((e) => e.ref)).toEqual(
      expect.arrayContaining(['brands BRD-0001', 'brands BRD-0002']),
    );
  });

  it('an audit sequence gap and a changed record without an audit row are reported', async () => {
    await plant(
      `insert into audit_log (id, action, record_id) values ('AUD-000100','X.TEST','BRD-0001'),('AUD-000104','X.TEST','BRD-0002')`,
      `update brands set row_version = 3 where id = 'BRD-0001'`,
      `update regions set row_version = 2 where id = 'REG-0001'`,
      `insert into audit_log (id, action, record_id) values ('AUD-000105','X.TEST','BRD-0001')`,
    );
    const { svc } = service(new FakeFileStore());
    const report = await svc.run(null);
    const refs = report.checks.audit_gaps.entries.map((e) => e.ref);
    expect(refs).toEqual(
      expect.arrayContaining(['AUD-000101', 'AUD-000102', 'AUD-000103', 'regions REG-0001']),
    );
    expect(refs).not.toContain('brands BRD-0001'); // it has an audit row
    expect(report.ok).toBe(false);
  });

  it('a backup whose bytes no longer match its manifest is reported; an intact one is not', async () => {
    const store = new FakeFileStore();
    const { kit, svc } = service(store);
    const day = await setRetention(db, kit, '14');
    kit.clock.at(new Date(`${day}T01:00:00.000Z`));
    const good = (await kit.service.take('nightly', null)).backup_id;
    kit.clock.at(new Date(`${day}T02:00:00.000Z`));
    const bad = (await kit.service.take('on_demand', null)).backup_id;
    expect((await svc.run(null)).checks.backup_hashes.count).toBe(0);
    const key = backupRules.backupKey(bad, 'data');
    const bytes = Uint8Array.from((await store.get(key))!);
    bytes[10] = bytes[10]! ^ 0x01;
    await store.remove(key);
    await store.put(key, bytes);
    const report = await svc.run(null);
    expect(report.backups_checked).toBe(2);
    expect(report.checks.backup_hashes.entries.every((e) => e.ref === bad)).toBe(true);
    expect(report.checks.backup_hashes.entries.map((e) => e.detail)).toContain(
      'data sha256 differs from the manifest',
    );
    expect(report.checks.backup_hashes.entries.map((e) => e.ref)).not.toContain(good);
    // a missing data object and a missing manifest are reported too
    await store.remove(backupRules.backupKey(good, 'data'));
    await store.remove(backupRules.backupKey(bad, 'manifest'));
    const refs = (await svc.run(null)).checks.backup_hashes.entries.map(
      (e) => `${e.ref}: ${e.detail}`,
    );
    expect(refs).toEqual(
      expect.arrayContaining([
        `${good}: the data object is missing`,
        `${bad}: the manifest is missing or unreadable`,
      ]),
    );
  });

  it('writes no row except its own audit row', async () => {
    const tables = ['brands', 'regions', 'status_history', 'settings', 'users', 'jobs'];
    const snap = async () => Promise.all(tables.map((t) => q(`select * from ${t}`)));
    const before = await snap();
    const auditBefore = (await q<{ n: bigint }>('select count(*) as n from audit_log'))[0]!.n;
    const { svc } = service(new FakeFileStore());
    await svc.run(null);
    expect(await snap()).toEqual(before);
    expect(Number((await q<{ n: bigint }>('select count(*) as n from audit_log'))[0]!.n)).toBe(
      Number(auditBefore) + 1,
    );
  });
});

describe('IntegrityService audit in the same transaction (FS-26 request item 6)', () => {
  it('a failing audit write rolls the whole run back: no INTEGRITY.RUN row, counters unchanged', async () => {
    const store = new FakeFileStore();
    const kit = backupKit(db, store);
    const failing = Object.create(kit.audit) as typeof kit.audit;
    failing.write = () => Promise.reject(new Error('forced'));
    const svc = new IntegrityService(
      kit.uow,
      new IntegrityRepository(),
      store,
      kit.clock,
      failing,
      kit.ids,
    );
    const runs = (
      await q<{ n: bigint }>(`select count(*) as n from audit_log where action = 'INTEGRITY.RUN'`)
    )[0]!.n;
    const counters = await q(`select * from id_counters order by 1, 2`);
    await expect(svc.run(null)).rejects.toThrow('forced');
    expect(
      (
        await q<{ n: bigint }>(`select count(*) as n from audit_log where action = 'INTEGRITY.RUN'`)
      )[0]!.n,
    ).toBe(runs);
    expect(await q(`select * from id_counters order by 1, 2`)).toEqual(counters);
  });
});
