import 'reflect-metadata';
import { FakeFileStore } from '../files/fake.file-store.js';
import { backupKit, seedRows, setRetention } from './backup-kit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { backupRules } from '@tdms/shared';
import { RestoreDrill } from './restore-drill.service.js';
import { RestoreRepository } from './restore.repository.js';

let source: TestDatabase;
let target: TestDatabase;
beforeAll(async () => {
  source = await setUpTestDatabase();
  // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
  await source.prisma.$transaction([
    source.prisma.$executeRawUnsafe(
      `alter table settings disable trigger settings_no_update_delete`,
    ),
    source.prisma.$executeRawUnsafe(`delete from settings`),
    source.prisma.$executeRawUnsafe(
      `alter table settings enable trigger settings_no_update_delete`,
    ),
  ]);
  target = await setUpTestDatabase(); // the throwaway database: created and migrated, then restored into
  await seedRows(source);
});
afterAll(async () => {
  await target.drop();
  await source.drop();
});

const q = async <T>(db: TestDatabase, sql: string): Promise<T[]> =>
  db.prisma.$queryRawUnsafe<T[]>(sql);

async function takeBackup(store: FakeFileStore): Promise<string> {
  const kit = backupKit(source, store);
  const day = await setRetention(source, kit, '14');
  kit.clock.at(new Date(`${day}T01:00:00.000Z`));
  return (await kit.service.take('on_demand', null)).backup_id;
}

describe('RestoreDrill (FS-26 request item 3)', () => {
  it('restores into a separate database and the counts and the hash equal the manifest', async () => {
    const store = new FakeFileStore();
    const id = await takeBackup(store);
    const drill = new RestoreDrill(store, new RestoreRepository(), source.url);
    const result = await drill.run(id, target.url);
    expect(result).toMatchObject({ backup_id: id, ok: true, problems: [] });
    expect(result.tables_checked).toBeGreaterThan(10);
    // the real content is there, not only the counts
    expect(
      (await q<{ name: string }>(target, 'select name from brands order by id')).map((r) => r.name),
    ).toEqual(['Alpha', 'Beta']);
    const err = await q<{ payload: unknown }>(target, 'select payload from error_log');
    expect(err[0]!.payload).toEqual({ a: [1, 2] });
    expect(await q(target, `select 1 from settings where setting_key = 'CFG-093'`)).toHaveLength(1);
    // an identity column continues after the highest restored id
    await target.prisma.$executeRawUnsafe(
      `insert into error_log (environment, error_class) values ('t','E')`,
    );
    const ids = await q<{ id: bigint }>(target, 'select id from error_log order by id');
    expect(Number(ids[1]!.id)).toBeGreaterThan(Number(ids[0]!.id));
    // the source was not changed by the drill (the audit row of the backup is the only extra row)
    expect(await q(source, 'select 1 from brands')).toHaveLength(2);
  });

  it('a second drill into the same database empties it first and still matches', async () => {
    const store = new FakeFileStore();
    const id = await takeBackup(store);
    const drill = new RestoreDrill(store, new RestoreRepository(), source.url);
    expect((await drill.run(id, target.url)).ok).toBe(true);
  });

  it('refuses the main database, even with other credentials in the URL', async () => {
    const store = new FakeFileStore();
    const id = await takeBackup(store);
    const drill = new RestoreDrill(store, new RestoreRepository(), source.url);
    await expect(drill.run(id, source.url)).rejects.toMatchObject({ code: 'BLOCKED_BY_RULE' });
    const other = new URL(source.url);
    other.username = 'someone';
    other.password = 'else';
    await expect(drill.run(id, other.toString())).rejects.toMatchObject({
      code: 'BLOCKED_BY_RULE',
    });
  });

  it('one flipped byte in the data object fails the drill and loads nothing', async () => {
    const store = new FakeFileStore();
    const id = await takeBackup(store);
    const key = backupRules.backupKey(id, 'data');
    const bytes = Uint8Array.from((await store.get(key))!);
    bytes[Math.floor(bytes.length / 2)] = bytes[Math.floor(bytes.length / 2)]! ^ 0x01;
    await store.remove(key);
    await store.put(key, bytes);
    await target.prisma.$executeRawUnsafe(`delete from brands`);
    const drill = new RestoreDrill(store, new RestoreRepository(), source.url);
    const result = await drill.run(id, target.url);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain('data sha256 differs from the manifest');
    expect(await q(target, 'select 1 from brands')).toHaveLength(0);
  });

  it('an unknown backup answers NOT_FOUND', async () => {
    const drill = new RestoreDrill(new FakeFileStore(), new RestoreRepository(), source.url);
    await expect(drill.run('BKP-20200101T000000Z-nightly', target.url)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('a target with another schema version is reported and not loaded', async () => {
    const store = new FakeFileStore();
    const id = await takeBackup(store);
    await target.prisma.$executeRawUnsafe(
      `update _meta set version = '9999' where version = (select max(version) from _meta)`,
    );
    const drill = new RestoreDrill(store, new RestoreRepository(), source.url);
    const result = await drill.run(id, target.url);
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/schema version/);
  });
});
