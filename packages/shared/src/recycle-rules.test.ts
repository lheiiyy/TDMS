// FS-24 T1: pure rules of the Recycle bin (delete, restore, snapshot, list query).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SNAPSHOT_MAX,
  checkDeleteRequest,
  checkListQuery,
  checkRestoreRequest,
  classifyRestoreError,
  decodeCursor,
  encodeCursor,
  serializeSnapshot,
  BIN_ID_PATTERN,
} from './recycle-rules.js';

const good = { entity: 'widgets', id: 'WID-0001', row_version: 2, reason: ' duplicate ' };
const paths = (r: { ok: boolean; fields?: { path: string; code: string }[] }): string[] =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);

test('checkDeleteRequest accepts a good body and trims the reason', () => {
  const r = checkDeleteRequest(good);
  assert.equal(r.ok, true);
  if (r.ok)
    assert.deepEqual(r.value, {
      entity: 'widgets',
      id: 'WID-0001',
      rowVersion: 2,
      reason: 'duplicate',
    });
});

test('checkDeleteRequest needs a reason (D021)', () => {
  assert.deepEqual(paths(checkDeleteRequest({ ...good, reason: '   ' })), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, reason: undefined })), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, reason: 'x'.repeat(501) })), [
    'reason:LENGTH',
  ]);
});

test('checkDeleteRequest refuses unknown fields, bad entity, bad id and bad row_version', () => {
  assert.deepEqual(paths(checkDeleteRequest({ ...good, role: 'Admin' })), ['role:UNKNOWN_FIELD']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, entity: 'Widgets;' })), ['entity:FORMAT']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, id: 'a\nb' })), ['id:FORMAT']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, row_version: 0 })), ['row_version:RANGE']);
  assert.deepEqual(paths(checkDeleteRequest({ ...good, row_version: '1' })), ['row_version:TYPE']);
  assert.equal(checkDeleteRequest(null).ok, false);
});

test('checkRestoreRequest checks the bin id and the reason', () => {
  const r = checkRestoreRequest({ recycle_id: 'RCB-000001', reason: ' mistake ' });
  assert.equal(r.ok && r.value.reason, 'mistake');
  assert.deepEqual(paths(checkRestoreRequest({ recycle_id: 'RAQ-000001', reason: 'x' })), [
    'recycle_id:FORMAT',
  ]);
  assert.deepEqual(paths(checkRestoreRequest({ recycle_id: 'RCB-000001' })), ['reason:REQUIRED']);
  assert.deepEqual(paths(checkRestoreRequest({ reason: 'x' })), ['recycle_id:REQUIRED']);
});

test('serializeSnapshot keeps the full row and refuses a snapshot over 50,000 characters', () => {
  const ok = serializeSnapshot({ id: 'A', name: 'n' });
  assert.deepEqual(ok, { ok: true, json: '{"id":"A","name":"n"}' });
  assert.deepEqual(serializeSnapshot({ big: 'x'.repeat(SNAPSHOT_MAX) }), {
    ok: false,
    reason: 'TOO_LARGE',
  });
  // boundary: compact JSON of exactly SNAPSHOT_MAX characters is accepted, one more is refused
  const pad = SNAPSHOT_MAX - JSON.stringify({ b: '' }).length;
  const atLimit = serializeSnapshot({ b: 'x'.repeat(pad) });
  assert.equal(atLimit.ok && atLimit.json.length, SNAPSHOT_MAX);
  assert.deepEqual(serializeSnapshot({ b: 'x'.repeat(pad + 1) }), {
    ok: false,
    reason: 'TOO_LARGE',
  });
  assert.deepEqual(serializeSnapshot([1]), { ok: false, reason: 'NOT_AN_OBJECT' });
  assert.deepEqual(serializeSnapshot(null), { ok: false, reason: 'NOT_AN_OBJECT' });
});

test('classifyRestoreError maps unique and foreign key violations only', () => {
  assert.equal(classifyRestoreError('23505'), 'DUPLICATE');
  assert.equal(classifyRestoreError('23503'), 'MISSING_PARENT');
  assert.equal(classifyRestoreError('40001'), 'OTHER');
  assert.equal(classifyRestoreError(undefined), 'OTHER');
});

test('cursor round trips and rejects foreign input', () => {
  const c = { at: '2026-12-18T01:02:03.123456Z', id: 'RCB-000007' };
  assert.deepEqual(decodeCursor(encodeCursor(c), BIN_ID_PATTERN), c);
  assert.equal(decodeCursor('not a cursor!', BIN_ID_PATTERN), null);
  assert.equal(decodeCursor(encodeCursor({ ...c, id: 'AUD-000001' }), BIN_ID_PATTERN), null);
  assert.equal(decodeCursor(undefined, BIN_ID_PATTERN), null);
});

test('checkListQuery defaults, limits and unknown keys', () => {
  const d = checkListQuery({});
  assert.equal(d.ok && d.value.limit, 50);
  assert.deepEqual(paths(checkListQuery({ limit: '51' })), ['limit:RANGE']);
  assert.deepEqual(paths(checkListQuery({ limit: '0' })), ['limit:RANGE']);
  assert.deepEqual(paths(checkListQuery({ limit: 'a' })), ['limit:TYPE']);
  assert.deepEqual(paths(checkListQuery({ cursor: 'zz' })), ['cursor:FORMAT']);
  assert.deepEqual(paths(checkListQuery({ q: '1' })), ['q:UNKNOWN_FIELD']);
});
