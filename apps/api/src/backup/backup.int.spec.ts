import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { backupRules } from '@tdms/shared';
import { FakeFileStore } from '../files/fake.file-store.js';
import { OffFileStore, type FileStore } from '../files/file-store.port.js';
import { LocalFileStore } from '../files/local.file-store.js';
import { backupKit, seedRows, setRetention } from './backup-kit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { orderTables } from './backup.repository.js';

let db: TestDatabase;
let dir: string;
beforeAll(async () => {
  db = await setUpTestDatabase();
  // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
  await db.prisma.$transaction([
    db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
    db.prisma.$executeRawUnsafe(`delete from settings`),
    db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
  ]);
  dir = await mkdtemp(join(tmpdir(), 'tdms-backup-'));
  await seedRows(db);
});
afterAll(async () => {
  await db.drop();
  await rm(dir, { recursive: true, force: true });
});

const count = async (table: string): Promise<number> =>
  Number(
    (await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(`select count(*) as n from "${table}"`))[0]!
      .n,
  );
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const at = (kit: ReturnType<typeof backupKit>, iso: string): void => kit.clock.at(new Date(iso));

describe('orderTables', () => {
  it('puts parents before children, ignores a self reference and survives a cycle', () => {
    expect(
      orderTables(
        ['c', 'b', 'a'],
        [
          ['c', 'b'],
          ['b', 'a'],
          ['a', 'a'],
        ],
      ),
    ).toEqual(['a', 'b', 'c']);
    expect(
      orderTables(
        ['x', 'y'],
        [
          ['x', 'y'],
          ['y', 'x'],
        ],
      ),
    ).toEqual(['x', 'y']);
  });
});

describe.each<[string, () => FileStore]>([
  ['fake', () => new FakeFileStore()],
  ['local', () => new LocalFileStore(join(dir, `s${Math.random().toString(36).slice(2)}`))],
])('BackupService with the %s store (FS-26 request items 1 and 2)', (_n, make) => {
  it('writes a data object and a manifest whose counts and sha256 match the database', async () => {
    const store = make();
    const kit = backupKit(db, store);
    const day = await setRetention(db, kit, '14');
    const stamp = day.replace(/-/g, '');
    const before = new Map<string, number>();
    for (const t of await kit.repo.readSnapshot((r) => r.tables())) before.set(t, await count(t));
    at(kit, `${day}T01:02:03.000Z`);
    const summary = await kit.service.take('nightly', null);
    expect(summary.backup_id).toBe(`BKP-${stamp}T010203Z-nightly`);
    const keys = await store.list('backups/');
    expect(keys).toEqual([
      `backups/BKP-${stamp}T010203Z-nightly.data.gz`,
      `backups/BKP-${stamp}T010203Z-nightly.manifest.json`,
    ]);
    const data = (await store.get(keys[0]!))!;
    const manifest = backupRules.parseManifest(
      new TextDecoder().decode((await store.get(keys[1]!))!),
    )!;
    expect(manifest.data_sha256).toBe(sha(data));
    expect(manifest.data_bytes).toBe(data.length);
    expect(manifest.trigger).toBe('nightly');
    expect(manifest.schema_version).toMatch(/^\d{4}$/);
    expect(manifest.tables.find((t) => t.name === '_meta')).toBeUndefined();
    // the counts are those of the snapshot, taken before the audit row of this backup was written
    for (const t of manifest.tables)
      expect({ t: t.name, rows: t.rows }).toEqual({ t: t.name, rows: before.get(t.name) });
    expect(manifest.tables.find((t) => t.name === 'brands')!.rows).toBe(2);
    // the audit row is written for this backup
    const audit = await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `select count(*) as n from audit_log where action = 'BACKUP.CREATED' and record_id = '${summary.backup_id}'`,
    );
    expect(Number(audit[0]!.n)).toBe(1);
    // the list shows the summary and no key or data
    const list = await kit.service.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ backup_id: summary.backup_id, valid: true });
    expect(JSON.stringify(list)).not.toContain('backups/');
  });

  it('a failed manifest write leaves nothing behind', async () => {
    const inner = make();
    const store = Object.create(inner) as FileStore;
    store.put = async (key: string, bytes: Uint8Array) => {
      if (key.endsWith('.manifest.json')) throw new Error('disk full');
      return inner.put(key, bytes);
    };
    const kit = backupKit(db, store);
    const day = await setRetention(db, kit, '14');
    at(kit, `${day}T02:00:00.000Z`);
    await expect(kit.service.take('on_demand', null)).rejects.toThrow('disk full');
    expect(await inner.list('backups/')).toEqual([]);
  });

  it('a backup that fails its check after writing is removed and nothing is pruned', async () => {
    const inner = make();
    const kit0 = backupKit(db, inner);
    const day = await setRetention(db, kit0, '1');
    const stamp = day.replace(/-/g, '');
    at(kit0, `${day}T03:00:00.000Z`);
    await kit0.service.take('nightly', null);
    expect(await inner.list('backups/')).toHaveLength(2);
    // the store now returns damaged bytes for reads of the data object
    const store = Object.create(inner) as FileStore;
    store.get = async (key: string) => {
      const b = await inner.get(key);
      if (b && key.endsWith('.data.gz')) {
        const c = Uint8Array.from(b);
        c[c.length - 1] = c[c.length - 1]! ^ 0xff;
        return c;
      }
      return b;
    };
    const kit = backupKit(db, store);
    kit.clock.set(day);
    at(kit, `${day}T04:00:00.000Z`);
    await expect(kit.service.take('nightly', null)).rejects.toMatchObject({ code: 'SERVER' });
    // the old backup is still there (the prune did not run) and the failed one left no object
    expect(await inner.list('backups/')).toEqual([
      `backups/BKP-${stamp}T030000Z-nightly.data.gz`,
      `backups/BKP-${stamp}T030000Z-nightly.manifest.json`,
    ]);
  });

  it('retention keeps the newest CFG-093 backups, nightly and on-demand together, and audits the prune', async () => {
    const store = make();
    const kit = backupKit(db, store);
    const day = await setRetention(db, kit, '3');
    const stamp = day.replace(/-/g, '');
    const triggers = ['nightly', 'on_demand', 'nightly', 'nightly', 'on_demand'] as const;
    for (let i = 0; i < triggers.length; i++) {
      at(kit, `${day}T0${i}:00:00.000Z`);
      await kit.service.take(triggers[i]!, null);
    }
    const ids = (await kit.service.list()).map((b) => b.backup_id);
    expect(ids).toEqual([
      `BKP-${stamp}T040000Z-on_demand`,
      `BKP-${stamp}T030000Z-nightly`,
      `BKP-${stamp}T020000Z-nightly`,
    ]);
    expect((await store.list('backups/')).length).toBe(6);
    const pruned = await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `select count(*) as n from audit_log where action = 'BACKUP.PRUNED'`,
    );
    expect(Number(pruned[0]!.n)).toBeGreaterThanOrEqual(1);
  });

  it('two backups in the same second: the second is refused and the first stays intact', async () => {
    const store = make();
    const kit = backupKit(db, store);
    const day = await setRetention(db, kit, '14');
    at(kit, `${day}T05:00:00.000Z`);
    const first = await kit.service.take('on_demand', null);
    await expect(kit.service.take('on_demand', null)).rejects.toMatchObject({ code: 'CONFLICT' });
    const list = await kit.service.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ backup_id: first.backup_id, valid: true });
  });

  it('an incomplete backup does not count toward the number kept', async () => {
    const store = make();
    const kit = backupKit(db, store);
    const day = await setRetention(db, kit, '2');
    const stamp = day.replace(/-/g, '');
    await store.put(`backups/BKP-${stamp}T070000Z-nightly.data.gz`, new Uint8Array([1]));
    for (let i = 0; i < 2; i++) {
      at(kit, `${day}T0${i}:00:00.000Z`);
      await kit.service.take('nightly', null);
    }
    const valid = (await kit.service.list()).filter((b) => b.valid);
    expect(valid).toHaveLength(2);
  });
});

describe('BackupService refusals', () => {
  it('CFG-093 not set: CONFIG_MISSING and nothing is written', async () => {
    const empty = await setUpTestDatabase();
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await empty.prisma.$transaction([
      empty.prisma.$executeRawUnsafe(
        `alter table settings disable trigger settings_no_update_delete`,
      ),
      empty.prisma.$executeRawUnsafe(`delete from settings`),
      empty.prisma.$executeRawUnsafe(
        `alter table settings enable trigger settings_no_update_delete`,
      ),
    ]);
    try {
      const store = new FakeFileStore();
      const kit = backupKit(empty, store);
      await expect(kit.service.take('nightly', null)).rejects.toMatchObject({
        code: 'CONFIG_MISSING',
      });
      expect(await store.list('backups/')).toEqual([]);
    } finally {
      await empty.drop();
    }
  });

  it('FILE_STORE_PROVIDER=off: EXTERNAL and nothing is read or written', async () => {
    const kit = backupKit(db, new OffFileStore());
    await expect(kit.service.take('nightly', null)).rejects.toMatchObject({ code: 'EXTERNAL' });
  });
});
