// Unit tests for the pure migration helpers. No database needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDownAllowed, checksum, groupMigrations, planMigrations } from './lib/migrations.mjs';

const files = ['0002_b.up.sql', '0001_a.down.sql', '0001_a.up.sql', '0002_b.down.sql', 'README.md'];

test('groupMigrations orders by version and ignores non-SQL files', () => {
  const list = groupMigrations(files);
  assert.deepEqual(
    list.map((m) => [m.version, m.name, m.upFile, m.downFile]),
    [
      ['0001', 'a', '0001_a.up.sql', '0001_a.down.sql'],
      ['0002', 'b', '0002_b.up.sql', '0002_b.down.sql'],
    ],
  );
});

test('groupMigrations refuses a missing down or up file', () => {
  assert.throws(() => groupMigrations(['0001_a.up.sql']), /has no down file/);
  assert.throws(() => groupMigrations(['0001_a.down.sql']), /has no up file/);
});

test('groupMigrations refuses bad names and a version used by two names', () => {
  assert.throws(() => groupMigrations(['1_a.up.sql']), /Bad migration file name/);
  assert.throws(() => groupMigrations(['0001_A.up.sql']), /Bad migration file name/);
  assert.throws(() => groupMigrations(['0001_a.up.sql', '0001_b.up.sql']), /used by two names/);
});

test('checksum is stable and changes with the text', () => {
  assert.equal(checksum('select 1;'), checksum('select 1;'));
  assert.notEqual(checksum('select 1;'), checksum('select 2;'));
  assert.match(checksum('x'), /^[0-9a-f]{64}$/);
});

const migrations = groupMigrations(files).map((m) => ({ ...m, upChecksum: 'c' + m.version }));

test('up plans the pending migrations in order, and respects steps', () => {
  assert.deepEqual(
    planMigrations({ migrations, applied: [], command: 'up' }).map((m) => m.version),
    ['0001', '0002'],
  );
  assert.deepEqual(
    planMigrations({ migrations, applied: [], command: 'up', steps: 1 }).map((m) => m.version),
    ['0001'],
  );
  const applied = [{ version: '0001', name: 'a', checksum: 'c0001' }];
  assert.deepEqual(
    planMigrations({ migrations, applied, command: 'up' }).map((m) => m.version),
    ['0002'],
  );
});

test('down plans the newest applied migrations first, one by default', () => {
  const applied = [
    { version: '0001', name: 'a', checksum: 'c0001' },
    { version: '0002', name: 'b', checksum: 'c0002' },
  ];
  assert.deepEqual(
    planMigrations({ migrations, applied, command: 'down' }).map((m) => m.version),
    ['0002'],
  );
  assert.deepEqual(
    planMigrations({ migrations, applied, command: 'down', steps: 5 }).map((m) => m.version),
    ['0002', '0001'],
  );
});

test('a checksum mismatch, a missing applied file and an out-of-order migration are refused', () => {
  assert.throws(
    () =>
      planMigrations({
        migrations,
        applied: [{ version: '0001', name: 'a', checksum: 'other' }],
        command: 'up',
      }),
    /Checksum mismatch/,
  );
  assert.throws(
    () =>
      planMigrations({
        migrations,
        applied: [{ version: '0009', name: 'z', checksum: 'x' }],
        command: 'up',
      }),
    /missing from the migrations folder/,
  );
  assert.throws(
    () =>
      planMigrations({
        migrations,
        applied: [{ version: '0002', name: 'b', checksum: 'c0002' }],
        command: 'up',
      }),
    /out of order/,
  );
});

test('down is refused in production only', () => {
  assert.throws(() => assertDownAllowed('production'), /Refusing to run down migrations/);
  assert.doesNotThrow(() => assertDownAllowed('development'));
  assert.doesNotThrow(() => assertDownAllowed(undefined));
});
