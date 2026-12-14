// FS-28 T2: pure master data rules for brands (DATA-MODEL ENT-010; plan L5).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_LIST_MAX_PAGE_SIZE,
  BRAND_NAME_MAX,
  PROGRAM_ID_PATTERN,
  REGION_ID_PATTERN,
  brandTransition,
  checkBrandCreate,
  checkBrandListQuery,
  checkBrandTransition,
  checkBrandUpdate,
  checkListQuery,
  checkPositionCreate,
  checkPositionUpdate,
  checkProgramCreate,
  checkProgramUpdate,
  checkRegionCreate,
  checkRegionUpdate,
  checkStationCreate,
  checkStationUpdate,
  checkTransition,
  isBrandCode,
  isBrandColour,
  masterTransition,
  stationValidityProblem,
  trimName,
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
  // FS-29 S9: the name is trimmed first, so a blank name is an empty one.
  assert.deepEqual(paths(checkBrandCreate({ code: 'FIG', name: '   ' })), ['name:LENGTH']);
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

// FS-29 T1: the shared name rule (S9) and the region, position, station and program rules (S1, S2).

test('trimName: trims a text name only, returns a new object and leaves anything else alone', () => {
  const body = { name: '  Figaro  ', code: ' FIG ' };
  assert.deepEqual(trimName(body), { name: 'Figaro', code: ' FIG ' });
  assert.deepEqual(body, { name: '  Figaro  ', code: ' FIG ' });
  for (const other of [null, 5, 'x', [1], { name: 5 }, { colour: '#000000' }])
    assert.equal(trimName(other), other);
});

test('brands: the name is trimmed before validation and storage (S9)', () => {
  assert.deepEqual(checkBrandCreate({ code: 'FIG', name: '  Figaro \t' }), {
    ok: true,
    value: { code: 'FIG', name: 'Figaro', colour: null },
  });
  assert.deepEqual(checkBrandUpdate({ row_version: 1, name: ' New ' }), {
    ok: true,
    value: { rowVersion: 1, name: 'New' },
  });
  // 80 characters after trimming pass; the spaces around them do not count
  assert.deepEqual(
    paths(checkBrandCreate({ code: 'FIG', name: ` ${'x'.repeat(BRAND_NAME_MAX)} ` })),
    [],
  );
});

test('regions: name only, trimmed, 1 to 80; update needs row_version and the name', () => {
  assert.deepEqual(checkRegionCreate({ name: ' North ' }), { ok: true, value: { name: 'North' } });
  assert.deepEqual(paths(checkRegionCreate({})), ['name:REQUIRED']);
  assert.deepEqual(paths(checkRegionCreate({ name: ' ' })), ['name:LENGTH']);
  assert.deepEqual(paths(checkRegionCreate({ name: 'x'.repeat(81) })), ['name:LENGTH']);
  assert.deepEqual(paths(checkRegionCreate({ name: 'N', code: 'N1' })), ['code:UNKNOWN_FIELD']);
  assert.deepEqual(checkRegionUpdate({ row_version: 2, name: 'South' }), {
    ok: true,
    value: { rowVersion: 2, name: 'South' },
  });
  assert.deepEqual(paths(checkRegionUpdate({ row_version: 2 })), ['$:REQUIRED']);
  assert.deepEqual(paths(checkRegionUpdate({ name: 'S' })), ['row_version:REQUIRED']);
});

test('positions: level staff or manager, requires_ho_techval required on create (no default)', () => {
  assert.deepEqual(
    checkPositionCreate({ name: 'Cook', level: 'staff', requires_ho_techval: false }),
    { ok: true, value: { name: 'Cook', level: 'staff', requires_ho_techval: false } },
  );
  assert.deepEqual(paths(checkPositionCreate({ name: 'Cook' })), [
    'level:REQUIRED',
    'requires_ho_techval:REQUIRED',
  ]);
  assert.deepEqual(
    paths(checkPositionCreate({ name: 'Cook', level: 'chef', requires_ho_techval: 'yes' })),
    ['level:ENUM', 'requires_ho_techval:TYPE'],
  );
  assert.deepEqual(checkPositionUpdate({ row_version: 1, level: 'manager' }), {
    ok: true,
    value: { rowVersion: 1, level: 'manager' },
  });
  assert.deepEqual(paths(checkPositionUpdate({ row_version: 1, level: null })), ['level:TYPE']);
});

test('stations: validity_months 1 to 120, required when certification is required, empty otherwise', () => {
  assert.deepEqual(
    checkStationCreate({ name: 'Grill', certification_required: true, validity_months: 12 }),
    { ok: true, value: { name: 'Grill', certification_required: true, validity_months: 12 } },
  );
  assert.deepEqual(checkStationCreate({ name: 'Bar', certification_required: false }), {
    ok: true,
    value: { name: 'Bar', certification_required: false, validity_months: null },
  });
  assert.deepEqual(paths(checkStationCreate({ name: 'G', certification_required: true })), [
    'validity_months:REQUIRED',
  ]);
  assert.deepEqual(
    paths(checkStationCreate({ name: 'G', certification_required: false, validity_months: 6 })),
    ['validity_months:VALUE'],
  );
  for (const bad of [0, 121])
    assert.deepEqual(
      paths(checkStationCreate({ name: 'G', certification_required: true, validity_months: bad })),
      ['validity_months:RANGE'],
    );
  assert.deepEqual(
    paths(checkStationCreate({ name: 'G', certification_required: true, validity_months: 1.5 })),
    ['validity_months:TYPE'],
  );
  assert.deepEqual(paths(checkStationCreate({ name: 'G' })), ['certification_required:REQUIRED']);
  assert.equal(stationValidityProblem(true, 120), null);
  assert.equal(stationValidityProblem(false, null), null);
  assert.equal(stationValidityProblem(true, null)?.code, 'REQUIRED');
  assert.equal(stationValidityProblem(false, 1)?.code, 'VALUE');
  // update checks only the shape; the service applies the rule to the merged record
  assert.deepEqual(checkStationUpdate({ row_version: 1, validity_months: null }), {
    ok: true,
    value: { rowVersion: 1, validity_months: null },
  });
});

test('programs: training_type text, duration_days 1 to 3650, has_post_test required', () => {
  const good = {
    name: 'Barista',
    training_type: 'onboarding',
    duration_days: 5,
    has_post_test: true,
  };
  assert.deepEqual(checkProgramCreate(good), { ok: true, value: good });
  assert.deepEqual(paths(checkProgramCreate({ name: 'B' })), [
    'training_type:REQUIRED',
    'duration_days:REQUIRED',
    'has_post_test:REQUIRED',
  ]);
  for (const d of [0, 3651])
    assert.deepEqual(paths(checkProgramCreate({ ...good, duration_days: d })), [
      'duration_days:RANGE',
    ]);
  assert.deepEqual(paths(checkProgramCreate({ ...good, duration_days: 3650 })), []);
  assert.deepEqual(paths(checkProgramCreate({ ...good, training_type: '' })), [
    'training_type:LENGTH',
  ]);
  assert.deepEqual(paths(checkProgramCreate({ ...good, training_type: '  ' })), [
    'training_type:FORMAT',
  ]);
  assert.deepEqual(paths(checkProgramCreate({ ...good, duration: 5 })), ['duration:UNKNOWN_FIELD']);
  assert.deepEqual(checkProgramUpdate({ row_version: 3, duration_days: 10 }), {
    ok: true,
    value: { rowVersion: 3, duration_days: 10 },
  });
});

test('shared transition body and status rule serve every entity', () => {
  assert.equal(checkBrandTransition, checkTransition);
  assert.deepEqual(masterTransition('active', 'deactivate'), { next: 'inactive', changed: true });
  assert.throws(
    () => masterTransition('closed' as never, 'deactivate', 'region'),
    /Unknown region status/,
  );
  assert.throws(() => masterTransition('active', 'delete' as never), /Unknown record action/);
});

test('list query: the cursor must be an id of the entity listed', () => {
  assert.deepEqual(checkListQuery({ cursor: 'REG-0002' }, REGION_ID_PATTERN), {
    ok: true,
    value: { status: 'active', pageSize: 50, after: 'REG-0002' },
  });
  assert.deepEqual(paths(checkListQuery({ cursor: 'BRD-0002' }, REGION_ID_PATTERN)), [
    'cursor:FORMAT',
  ]);
  assert.deepEqual(paths(checkListQuery({ cursor: 'PRG-12' }, PROGRAM_ID_PATTERN)), [
    'cursor:FORMAT',
  ]);
});

// FS-29 T9: locations (DATA-MODEL ENT-012; plan S1).
import {
  LOCATION_ID_PATTERN,
  checkLocationCreate,
  checkLocationUpdate,
  locationDatesProblem,
} from './master-data.js';

const LOC = { location_type: 'Store', name: ' Store One ', brand_id: 'BRD-0001' };

test('location create: required fields, trimmed name, absent optional fields are null', () => {
  const r = checkLocationCreate(LOC);
  assert.deepEqual(r, {
    ok: true,
    value: {
      location_type: 'Store',
      name: 'Store One',
      brand_id: 'BRD-0001',
      region_id: null,
      date_opened: null,
      date_closed: null,
      visit_frequency: null,
      ownership_type: null,
      address: null,
    },
  });
  assert.deepEqual(paths(checkLocationCreate({})), [
    'location_type:REQUIRED',
    'name:REQUIRED',
    'brand_id:REQUIRED',
  ]);
});

test('location create: formats, lengths, dates and unknown fields', () => {
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, brand_id: 'brd-1' })), ['brand_id:FORMAT']);
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, region_id: 'REG-1' })), [
    'region_id:FORMAT',
  ]);
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, date_opened: '2026-02-30' })), [
    'date_opened:FORMAT',
  ]);
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, ownership_type: 'x'.repeat(41) })), [
    'ownership_type:LENGTH',
  ]);
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, address: 'a'.repeat(201) })), [
    'address:LENGTH',
  ]);
  assert.deepEqual(paths(checkLocationCreate({ ...LOC, status: 'inactive' })), [
    'status:UNKNOWN_FIELD',
  ]);
  assert.equal(checkLocationCreate({ ...LOC, region_id: null, address: null }).ok, true);
});

test('location dates: the closing date is never before the opening date', () => {
  assert.equal(locationDatesProblem('2026-01-02', '2026-01-01')?.path, 'date_closed');
  assert.equal(locationDatesProblem('2026-01-01', '2026-01-01'), null);
  assert.equal(locationDatesProblem(null, '2026-01-01'), null);
  assert.deepEqual(
    paths(checkLocationCreate({ ...LOC, date_opened: '2026-05-01', date_closed: '2026-04-30' })),
    ['date_closed:RANGE'],
  );
});

test('location update: row_version and at least one field; both dates sent are compared', () => {
  assert.deepEqual(paths(checkLocationUpdate({ row_version: 1 })), ['$:REQUIRED']);
  assert.deepEqual(checkLocationUpdate({ row_version: 3, region_id: null, name: ' N ' }), {
    ok: true,
    value: { rowVersion: 3, region_id: null, name: 'N' },
  });
  assert.deepEqual(
    paths(
      checkLocationUpdate({ row_version: 1, date_opened: '2026-05-01', date_closed: '2026-01-01' }),
    ),
    ['date_closed:RANGE'],
  );
  assert.equal(LOCATION_ID_PATTERN.test('LOC-0001'), true);
  assert.equal(LOCATION_ID_PATTERN.test('LOC-1'), false);
});
