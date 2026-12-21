// FS-26 T1: pure backup rules (retention G-02/CFG-093, manifest, key form).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backupIdOf,
  backupKey,
  buildManifest,
  chooseRetention,
  compareManifest,
  parseBackupKey,
  parseManifest,
} from './backup-rules.js';

const SHA = 'a'.repeat(64);
const manifest = () =>
  buildManifest({
    createdAtIso: '2026-12-21T01:02:03.456Z',
    schemaVersion: '0020',
    trigger: 'nightly',
    tables: [
      { name: 'brands', rows: 3 },
      { name: 'users', rows: 2 },
    ],
    dataSha256: SHA,
    dataBytes: 100,
  });

test('backup id and keys are made from the time and the trigger only', () => {
  const id = backupIdOf('2026-12-21T01:02:03.456Z', 'on_demand');
  assert.equal(id, 'BKP-20261221T010203Z-on_demand');
  assert.equal(backupKey(id, 'data'), 'backups/BKP-20261221T010203Z-on_demand.data.gz');
  assert.equal(backupKey(id, 'manifest'), 'backups/BKP-20261221T010203Z-on_demand.manifest.json');
  assert.deepEqual(parseBackupKey(backupKey(id, 'manifest')), {
    id,
    part: 'manifest',
    trigger: 'on_demand',
  });
  assert.throws(() => backupIdOf('not a time', 'nightly'));
  assert.throws(() => backupIdOf('2026-12-21T01:02:03Z', 'weekly' as never));
  assert.throws(() => backupKey('../x', 'data'));
});

test('parseBackupKey refuses every other key', () => {
  for (const k of [
    'files/FIL-000001',
    'backups/../x',
    'backups/BKP-20261221T010203Z-nightly.sql',
    'backups/BKP-20261221T010203Z-weekly.data.gz',
    'x/backups/BKP-20261221T010203Z-nightly.data.gz',
    '',
  ])
    assert.equal(parseBackupKey(k), null, k);
});

test('manifest round trip and parse failures', () => {
  const m = manifest();
  assert.equal(m.backup_id, 'BKP-20261221T010203Z-nightly');
  assert.deepEqual(parseManifest(JSON.stringify(m)), m);
  assert.equal(parseManifest('{'), null);
  assert.equal(parseManifest('[]'), null);
  assert.equal(parseManifest(JSON.stringify({ ...m, data_sha256: 'zz' })), null);
  assert.equal(parseManifest(JSON.stringify({ ...m, format: 2 })), null);
  assert.equal(parseManifest(JSON.stringify({ ...m, tables: [{ name: 'a' }] })), null);
  assert.throws(() =>
    buildManifest({
      ...{
        createdAtIso: '2026-12-21T01:02:03Z',
        schemaVersion: '1',
        trigger: 'nightly' as const,
        tables: [],
        dataBytes: 1,
      },
      dataSha256: 'short',
    }),
  );
});

test('compareManifest: a match is empty; one count or one hash difference is reported', () => {
  const m = manifest();
  assert.deepEqual(
    compareManifest(m, { sha256: SHA, bytes: 100, rows: { brands: 3, users: 2 } }),
    [],
  );
  assert.deepEqual(compareManifest(m, { sha256: 'b'.repeat(64) }), [
    'data sha256 differs from the manifest',
  ]);
  assert.deepEqual(compareManifest(m, { bytes: 99 }), ['data size differs from the manifest']);
  assert.deepEqual(compareManifest(m, { rows: { brands: 4, users: 2 } }), [
    'table brands has 4 rows, manifest says 3',
  ]);
  assert.deepEqual(compareManifest(m, { rows: { brands: 3 } }), ['table users is missing']);
  assert.deepEqual(compareManifest(m, { rows: { brands: 3, users: 2, extra: 0 } }), [
    'table extra is not in the manifest',
  ]);
});

const ids = (n: number): string[] =>
  Array.from(
    { length: n },
    (_, i) => `BKP-202612${String(i + 1).padStart(2, '0')}T000000Z-nightly`,
  );

test('retention: fewer than N, exactly N and more than N backups', () => {
  assert.deepEqual(chooseRetention(ids(3), 14, true), { keep: ids(3).reverse(), prune: [] });
  assert.deepEqual(chooseRetention(ids(14), 14, true).prune, []);
  const r = chooseRetention(ids(16), 14, true);
  assert.equal(r.keep.length, 14);
  assert.deepEqual(r.prune, ['BKP-20261202T000000Z-nightly', 'BKP-20261201T000000Z-nightly']);
  assert.equal(r.keep[0], 'BKP-20261216T000000Z-nightly');
});

test('retention counts nightly and on-demand together, newest first', () => {
  const mixed = [
    'BKP-20261201T000000Z-nightly',
    'BKP-20261202T000000Z-on_demand',
    'BKP-20261203T000000Z-nightly',
  ];
  assert.deepEqual(chooseRetention(mixed, 2, true), {
    keep: ['BKP-20261203T000000Z-nightly', 'BKP-20261202T000000Z-on_demand'],
    prune: ['BKP-20261201T000000Z-nightly'],
  });
});

test('retention never prunes when the newest backup failed verification', () => {
  assert.deepEqual(chooseRetention(ids(16), 14, false).prune, []);
});

test('retention refuses a missing or bad N and never goes below one', () => {
  for (const bad of [undefined, null, 0, -1, 1.5, '14', NaN])
    assert.throws(() => chooseRetention(ids(3), bad, true), RangeError);
  assert.equal(chooseRetention(ids(3), 1, true).keep.length, 1);
  assert.deepEqual(chooseRetention([], 14, true), { keep: [], prune: [] });
});
