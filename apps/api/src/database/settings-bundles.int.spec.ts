import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { IdCounterRepository } from './id-counter.repository.js';
import { IdService } from './id.service.js';
import type { Transaction } from './transaction.js';

// FS-12 PR 1 against the real migrations (db/migrations 0006): settings_bundles (VER) and
// settings_bundle_members (APP), DATA-MODEL ENT-009. Both are insert-only; a member points at a real
// version of its own setting key, is never a future version (guard a) and can only be added in the
// transaction that created its bundle version (guard b). Plan decisions 1, 2 and 5 (issue #81).
describe('settings_bundles and settings_bundle_members (integration, real PostgreSQL; FS-12)', () => {
  let db: TestDatabase;
  const idSvc = new IdService(new IdCounterRepository());

  const columns = async (table: string): Promise<Record<string, string>> => {
    const rows = await db.prisma.$queryRawUnsafe<
      { column_name: string; data_type: string; is_nullable: string }[]
    >(
      `select column_name, data_type, is_nullable from information_schema.columns
       where table_schema = 'public' and table_name = '${table}'`,
    );
    return Object.fromEntries(
      rows.map((r) => [
        r.column_name,
        `${r.data_type}${r.is_nullable === 'NO' ? ' not null' : ''}`,
      ]),
    );
  };
  const exec = (sql: string) => db.prisma.$executeRawUnsafe(sql);
  const count = async (sql: string): Promise<number> =>
    (await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${sql}`))[0]!
      .n;
  const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    db.prisma.$transaction((tx) => fn(tx));
  const bundle = (id: string, key: string, no: number, from: string, sup: string | null) =>
    `insert into settings_bundles (id, bundle_key, version_no, effective_from, supersedes_id)
     values ('${id}', '${key}', ${String(no)}, '${from}', ${sup ? `'${sup}'` : 'null'})`;
  const member = (id: string, bv: string, key: string, sv: string) =>
    `insert into settings_bundle_members (id, bundle_version_id, setting_key, setting_version_id)
     values ('${id}', '${bv}', '${key}', '${sv}')`;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    // Test-only settings rows (no real key is registered or invented here).
    await exec(
      `insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id) values
       ('SET-900001', 'test.a', '1', 'integer', 'test', '2026-01-01', null),
       ('SET-900002', 'test.b', '2', 'integer', 'test', '2026-01-01', null),
       ('SET-900003', 'test.a', '3', 'integer', 'test', '2026-06-01', 'SET-900001')`,
    );
    // Bundle version 1 of test.bundle with its two members, in one transaction.
    await inTx(async (tx) => {
      await tx.$executeRawUnsafe(bundle('SBV-900001', 'test.bundle', 1, '2026-02-01', null));
      await tx.$executeRawUnsafe(member('SBM-900001', 'SBV-900001', 'test.a', 'SET-900001'));
      await tx.$executeRawUnsafe(member('SBM-900002', 'SBV-900001', 'test.b', 'SET-900002'));
    });
  });

  afterAll(async () => {
    await db.drop();
  });

  it('settings_bundles has the VER columns of plan decision 1 (set_by for created_by)', async () => {
    expect(await columns('settings_bundles')).toEqual({
      id: 'text not null',
      bundle_key: 'text not null',
      version_no: 'integer not null',
      effective_from: 'date not null',
      set_by: 'text',
      reason: 'text',
      supersedes_id: 'text',
      created_at: 'timestamp with time zone not null',
    });
  });

  it('settings_bundle_members has the APP columns of plan decision 1 (rows, not a blob, P10)', async () => {
    expect(await columns('settings_bundle_members')).toEqual({
      id: 'text not null',
      bundle_version_id: 'text not null',
      setting_key: 'text not null',
      setting_version_id: 'text not null',
      created_at: 'timestamp with time zone not null',
    });
  });

  it('a bundle version and its members saved in one transaction are kept (acceptance 1)', async () => {
    expect(await count(`settings_bundle_members where bundle_version_id = 'SBV-900001'`)).toBe(2);
  });

  it('rejects UPDATE, DELETE and TRUNCATE on both tables (immutable, acceptance 1)', async () => {
    for (const sql of [
      `update settings_bundles set reason = 'x' where id = 'SBV-900001'`,
      `delete from settings_bundles where id = 'SBV-900001'`,
      `truncate settings_bundles cascade`,
      `update settings_bundle_members set setting_version_id = 'SET-900003' where id = 'SBM-900001'`,
      `delete from settings_bundle_members where id = 'SBM-900001'`,
      `truncate settings_bundle_members`,
    ])
      await expect(exec(sql)).rejects.toThrow(/insert-only/);
    expect(await count(`settings_bundle_members where bundle_version_id = 'SBV-900001'`)).toBe(2);
  });

  it('a member cannot be added to a bundle version in a later transaction (guard b)', async () => {
    await expect(exec(member('SBM-900010', 'SBV-900001', 'test.a', 'SET-900001'))).rejects.toThrow(
      /is closed/,
    );
    await expect(
      inTx((tx) =>
        tx.$executeRawUnsafe(member('SBM-900011', 'SBV-900001', 'test.a', 'SET-900001')),
      ),
    ).rejects.toThrow(/is closed/);
    expect(await count(`settings_bundle_members where bundle_version_id = 'SBV-900001'`)).toBe(2);
  });

  it('guard b holds under a savepoint (now() is the transaction start; xmin would not be)', async () => {
    await inTx(async (tx) => {
      await tx.$executeRawUnsafe(`savepoint s1`);
      await tx.$executeRawUnsafe(bundle('SBV-900020', 'test.save', 1, '2026-02-01', null));
      await tx.$executeRawUnsafe(`release savepoint s1`);
      await tx.$executeRawUnsafe(`savepoint s2`);
      await tx.$executeRawUnsafe(member('SBM-900020', 'SBV-900020', 'test.a', 'SET-900001'));
      await tx.$executeRawUnsafe(`release savepoint s2`);
    });
    expect(await count(`settings_bundle_members where bundle_version_id = 'SBV-900020'`)).toBe(1);
  });

  it('a member cannot point at a future settings version (guard a, acceptance 3)', async () => {
    // SET-900003 starts on 2026-06-01, after the bundle version's 2026-03-01.
    await expect(
      inTx(async (tx) => {
        await tx.$executeRawUnsafe(bundle('SBV-900030', 'test.future', 1, '2026-03-01', null));
        await tx.$executeRawUnsafe(member('SBM-900030', 'SBV-900030', 'test.a', 'SET-900003'));
      }),
    ).rejects.toThrow(/after bundle version/);
    expect(await count(`settings_bundles where id = 'SBV-900030'`)).toBe(0);
    // The same version on or after its own date is accepted.
    await inTx(async (tx) => {
      await tx.$executeRawUnsafe(bundle('SBV-900031', 'test.future', 1, '2026-06-01', null));
      await tx.$executeRawUnsafe(member('SBM-900031', 'SBV-900031', 'test.a', 'SET-900003'));
    });
  });

  it('a member must point at a version of its own setting key, once per key', async () => {
    const attempt = (sql: string) =>
      inTx(async (tx) => {
        await tx.$executeRawUnsafe(bundle('SBV-900040', 'test.keys', 1, '2026-07-01', null));
        await tx.$executeRawUnsafe(sql);
      });
    // SET-900002 is a version of test.b, not test.a
    await expect(
      attempt(member('SBM-900040', 'SBV-900040', 'test.a', 'SET-900002')),
    ).rejects.toThrow(/settings_bundle_members_setting_fk/);
    await expect(
      attempt(member('SBM-900041', 'SBV-900040', 'test.a', 'SET-999999')),
    ).rejects.toThrow(/settings_bundle_members_setting_fk/);
    await expect(
      inTx(async (tx) => {
        await tx.$executeRawUnsafe(bundle('SBV-900042', 'test.keys', 1, '2026-07-01', null));
        await tx.$executeRawUnsafe(member('SBM-900042', 'SBV-900042', 'test.a', 'SET-900001'));
        await tx.$executeRawUnsafe(member('SBM-900043', 'SBV-900042', 'test.a', 'SET-900003'));
      }),
    ).rejects.toThrow(/settings_bundle_members_version_key_unique/);
    await expect(exec(member('SBM-900044', 'SBV-999999', 'test.a', 'SET-900001'))).rejects.toThrow(
      /settings_bundle_members_bundle_fk/,
    );
  });

  it('keeps the supersedes chain: one successor, same key, never itself; version 1 alone has none', async () => {
    await exec(bundle('SBV-900050', 'test.chain', 1, '2026-01-01', null));
    await exec(bundle('SBV-900051', 'test.chain', 2, '2026-02-01', 'SBV-900050'));
    for (const [sql, rule] of [
      // a fork: SBV-900050 superseded a second time
      [bundle('SBV-900052', 'test.chain', 3, '2026-03-01', 'SBV-900050'), /supersedes_id_unique/],
      // a cross-key chain
      [bundle('SBV-900053', 'test.other', 2, '2026-03-01', 'SBV-900051'), /supersedes_same_key/],
      // itself
      [bundle('SBV-900054', 'test.self', 2, '2026-03-01', 'SBV-900054'), /not_self_superseding/],
      // version 1 with a predecessor, version 2 without one
      [bundle('SBV-900055', 'test.chain', 1, '2026-03-01', 'SBV-900051'), /first_version_only/],
      [bundle('SBV-900056', 'test.fresh', 2, '2026-03-01', null), /first_version_only/],
      // the same version number or the same date twice for one key
      [bundle('SBV-900057', 'test.chain', 2, '2026-04-01', 'SBV-900051'), /key_version_unique/],
      [
        bundle('SBV-900058', 'test.chain', 3, '2026-02-01', 'SBV-900051'),
        /key_effective_from_unique/,
      ],
      // ID formats
      [bundle('SBV-0001', 'test.fmt', 1, '2026-01-01', null), /settings_bundles_id_format/],
      [bundle('SBV-900059', '', 1, '2026-01-01', null), /settings_bundles_key_not_empty/],
    ] as const)
      await expect(exec(sql)).rejects.toThrow(rule);
    await expect(
      inTx(async (tx) => {
        await tx.$executeRawUnsafe(bundle('SBV-900060', 'test.fmt2', 1, '2026-01-01', null));
        await tx.$executeRawUnsafe(member('SBM-1', 'SBV-900060', 'test.a', 'SET-900001'));
      }),
    ).rejects.toThrow(/settings_bundle_members_id_format/);
  });

  it('SBV and SBM allocate through IdService and fit the id formats (plan decision 2)', async () => {
    const [sbv, sbm] = await inTx(async (tx) => [
      await idSvc.allocate('SBV', undefined, tx),
      await idSvc.allocate('SBM', undefined, tx),
    ]);
    expect(sbv).toBe('SBV-000001');
    expect(sbm).toBe('SBM-000001');
    await inTx(async (tx) => {
      await tx.$executeRawUnsafe(bundle(sbv, 'test.alloc', 1, '2026-02-01', null));
      await tx.$executeRawUnsafe(member(sbm, sbv, 'test.b', 'SET-900002'));
    });
    expect(await count(`settings_bundle_members where id = '${sbm}'`)).toBe(1);
  });
});
