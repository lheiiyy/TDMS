// FS-28 T2: pure master data rules for brands (DATA-MODEL ENT-010; plan L5).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_LIST_MAX_PAGE_SIZE,
  BRAND_NAME_MAX,
  brandTransition,
  checkBrandCreate,
  checkBrandListQuery,
  checkBrandTransition,
  checkBrandUpdate,
  isBrandCode,
  isBrandColour,
} from './master-data.js';

const paths = (r: { ok: boolean; fields?: { path: string; code: string }[] }) =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);

test('code: 2 to 10 capital letters or digits', () => {
  for (const good of ['AB', 'FIG', 'A1', '1234567890', 'ABCDEFGHIJ'])
    assert.equal(isBrandCode(good), true, good);
  for (const bad of ['A', 'ab', 'Fig', 'ABCDEFGHIJK', 'A B', 'A-B', 'ÄB', '', ' AB', 'AB\n'])
    assert.equal(isBrandCode(bad), false, JSON.stringify(bad));
  assert.equal(isBrandCode(12), false);
});

test('colour: #RRGGBB (hex digits, either case) only', () => {
  for (const good of ['#000000', '#FFFFFF', '#a0B1c2']) assert.equal(isBrandColour(good), true);
  for (const bad of ['', '#FFF', 'FFFFFF', '#GGGGGG', '#1234567', 'red', '#12345 '])
    assert.equal(isBrandColour(bad), false);
});

test('create: valid input gives the clean value; empty colour becomes null', () => {
  const r = checkBrandCreate({ code: 'FIG', name: 'Figaro', colour: '' });
  assert.deepEqual(r, { ok: true, value: { code: 'FIG', name: 'Figaro', colour: null } });
  const n = checkBrandCreate({ code: 'FIG', name: 'Figaro' });
  assert.deepEqual(n, { ok: true, value: { code: 'FIG', name: 'Figaro', colour: null } });
  const c = checkBrandCreate({ code: 'FIG', name: 'Figaro', colour: '#AA0011' });
  assert.deepEqual(c, { ok: true, value: { code: 'FIG', name: 'Figaro', colour: '#AA0011' } });
  const z = checkBrandCreate({ code: 'FIG', name: 'Figaro', colour: null });
  assert.deepEqual(z, { ok: true, value: { code: 'FIG', name: 'Figaro', colour: null } });
});

test('create: missing, wrong type, bad format, length and unknown fields', () => {
  assert.deepEqual(paths(checkBrandCreate({})), ['code:REQUIRED', 'name:REQUIRED']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'fig', name: 'X' })), ['code:FORMAT']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 5 })), ['name:TYPE']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: '' })), ['name:LENGTH']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: '   ' })), ['name:FORMAT']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 'a\u0007b' })), ['name:FORMAT']);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 'x'.repeat(BRAND_NAME_MAX) })), []);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 'x'.repeat(BRAND_NAME_MAX + 1) })), [
    'name:LENGTH',
  ]);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 'X', colour: 'red' })), [
    'colour:FORMAT',
  ]);
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: 'X', status: 'active' })), [
    'status:UNKNOWN_FIELD',
  ]);
  assert.deepEqual(paths(checkBrandCreate(null)), ['$:TYPE']);
  assert.deepEqual(paths(checkBrandCreate([])), ['$:TYPE']);
});

test('create: a message never carries the submitted value', () => {
  const r = checkBrandCreate({ code: 'secret-value', name: 'X' });
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(r).includes('secret-value'), false);
});

test('update: row_version is required; name and colour are optional but one is needed; code cannot be sent', () => {
  assert.deepEqual(checkBrandUpdate({ row_version: 2, name: 'New' }), {
    ok: true,
    value: { rowVersion: 2, name: 'New' },
  });
  assert.deepEqual(checkBrandUpdate({ row_version: 1, colour: '' }), {
    ok: true,
    value: { rowVersion: 1, colour: null },
  });
  assert.deepEqual(paths(checkBrandUpdate({ name: 'New' })), ['row_version:REQUIRED']);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: 0, name: 'N' })), ['row_version:RANGE']);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: 1.5, name: 'N' })), ['row_version:TYPE']);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: '1', name: 'N' })), ['row_version:TYPE']);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: 1 })), ['$:REQUIRED']);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: 1, code: 'NEW' })), [
    'code:UNKNOWN_FIELD',
  ]);
  assert.deepEqual(paths(checkBrandUpdate({ row_version: 1, name: null })), ['name:TYPE']);
});

test('deactivate and reactivate: row_version required; reason optional text', () => {
  assert.deepEqual(checkBrandTransition({ row_version: 3 }), {
    ok: true,
    value: { rowVersion: 3, reason: null },
  });
  assert.deepEqual(checkBrandTransition({ row_version: 3, reason: 'Closed down' }), {
    ok: true,
    value: { rowVersion: 3, reason: 'Closed down' },
  });
  assert.deepEqual(checkBrandTransition({ row_version: 3, reason: '  ' }), {
    ok: true,
    value: { rowVersion: 3, reason: null },
  });
  assert.deepEqual(paths(checkBrandTransition({})), ['row_version:REQUIRED']);
  assert.deepEqual(paths(checkBrandTransition({ row_version: 1, reason: 4 })), ['reason:TYPE']);
  assert.deepEqual(paths(checkBrandTransition({ row_version: 1, extra: 1 })), [
    'extra:UNKNOWN_FIELD',
  ]);
});

test('status transitions: deactivate active, reactivate inactive; the same status is no change', () => {
  assert.deepEqual(brandTransition('active', 'deactivate'), { next: 'inactive', changed: true });
  assert.deepEqual(brandTransition('inactive', 'reactivate'), { next: 'active', changed: true });
  assert.deepEqual(brandTransition('inactive', 'deactivate'), { next: 'inactive', changed: false });
  assert.deepEqual(brandTransition('active', 'reactivate'), { next: 'active', changed: false });
  assert.throws(() => brandTransition('closed' as never, 'deactivate'), /Unknown brand status/);
  assert.throws(() => brandTransition('active', 'delete' as never), /Unknown brand action/);
});

test('list query: defaults, status filter, page size 1 to 50, cursor is a brand id', () => {
  assert.deepEqual(checkBrandListQuery({}), {
    ok: true,
    value: { status: 'active', pageSize: BRAND_LIST_MAX_PAGE_SIZE, after: null },
  });
  assert.deepEqual(checkBrandListQuery({ status: 'all', page_size: '2', cursor: 'BRD-0002' }), {
    ok: true,
    value: { status: 'all', pageSize: 2, after: 'BRD-0002' },
  });
  assert.deepEqual(paths(checkBrandListQuery({ status: 'closed' })), ['status:ENUM']);
  assert.deepEqual(paths(checkBrandListQuery({ page_size: '0' })), ['page_size:RANGE']);
  assert.deepEqual(paths(checkBrandListQuery({ page_size: '51' })), ['page_size:RANGE']);
  assert.deepEqual(paths(checkBrandListQuery({ page_size: '2.5' })), ['page_size:TYPE']);
  assert.deepEqual(paths(checkBrandListQuery({ page_size: 'x' })), ['page_size:TYPE']);
  assert.deepEqual(paths(checkBrandListQuery({ cursor: 'LKP-0001' })), ['cursor:FORMAT']);
  assert.deepEqual(paths(checkBrandListQuery({ sort: 'name' })), ['sort:UNKNOWN_FIELD']);
  assert.deepEqual(paths(checkBrandListQuery({ status: ['a', 'b'] })), ['status:TYPE']);
});
