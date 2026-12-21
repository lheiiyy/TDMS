import 'reflect-metadata';
import { FakeFileStore } from '../files/fake.file-store.js';
import { backupKit, seedRows, setRetention } from '../test-support/backup-kit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { runBackupNightly, type BackupCliRuntime } from './backup-nightly.js';

let db: TestDatabase;
beforeAll(async () => {
  db = await setUpTestDatabase();
  await seedRows(db);
});
afterAll(async () => db.drop());

describe('backup:nightly command (FS-26 request item 2)', () => {
  it('writes one verified backup, prints one line without a secret, exits 0', async () => {
    const store = new FakeFileStore();
    const kit = backupKit(db, store);
    await setRetention(db, kit, '14');
    const out: string[] = [];
    const err: string[] = [];
    const runtime: BackupCliRuntime = {
      take: (t) => kit.service.take(t, null),
      close: async () => undefined,
    };
    const code = await runBackupNightly(
      { DATABASE_URL: db.url },
      (l) => out.push(l),
      (l) => err.push(l),
      () => runtime,
    );
    expect(code).toBe(0);
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^Backup BKP-\d{8}T\d{6}Z-nightly written: \d+ tables, \d+ rows\.$/);
    expect(out[0]).not.toContain(db.url);
    expect(await store.list('backups/')).toHaveLength(2);
  });

  it('refuses a missing DATABASE_URL and reports a failed backup by code only', async () => {
    const err: string[] = [];
    expect(
      await runBackupNightly(
        {},
        () => undefined,
        (l) => err.push(l),
      ),
    ).toBe(1);
    expect(err[0]).toMatch(/DATABASE_URL/);
    const failing: BackupCliRuntime = {
      take: () =>
        Promise.reject(
          Object.assign(new Error('secret=postgres://u:p@h/db'), { code: 'EXTERNAL' }),
        ),
      close: async () => undefined,
    };
    const err2: string[] = [];
    expect(
      await runBackupNightly(
        { DATABASE_URL: 'x' },
        () => undefined,
        (l) => err2.push(l),
        () => failing,
      ),
    ).toBe(1);
    expect(err2).toEqual(['Backup failed (EXTERNAL). Nothing was pruned.']);
  });
});
