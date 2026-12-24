import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, MASTER_KINDS } from './import-rules.js';
import {
  CONTRACTS,
  canonicalRowsText,
  checkMasterRow,
  columnsOf,
  isMasterKind,
} from './master-import-rules.js';

const eq = (a: unknown, b: unknown) => assert.deepStrictEqual(a, b);

describe('master import kinds and contracts (FS-32)', () => {
  it('lists the five master kinds beside the FS-31 kinds', () => {
    eq([...MASTER_KINDS], ['brand', 'region', 'store', 'position', 'station']);
    for (const k of MASTER_KINDS) {
      assert.ok((KINDS as readonly string[]).includes(k));
      assert.equal(isMasterKind(k), true);
      assert.equal(CONTRACTS[k].required[0], 'legacy_ref');
    }
    assert.equal(isMasterKind('trainee'), false);
  });
  it('orders columns required first, then optional', () => {
    eq(columnsOf('brand'), ['legacy_ref', 'code', 'name', 'colour']);
  });
});

describe('checkMasterRow', () => {
  it('accepts a brand row and trims it', () => {
    const r = checkMasterRow('brand', {
      legacy_ref: ' B1 ',
      code: 'FIG',
      name: ' Figaro ',
      colour: '',
    });
    eq(r.errors, []);
    assert.equal(r.legacyRef, 'B1');
    eq(r.body, { code: 'FIG', name: 'Figaro', colour: null });
  });
  it('reports a brand row problem by column and code, never by value', () => {
    const r = checkMasterRow('brand', { legacy_ref: 'B1', code: 'bad code', name: '' });
    assert.equal(r.body, null);
    eq(r.errors.map((e) => e.field).sort(), ['code', 'name']);
    assert.ok(!JSON.stringify(r.errors).includes('bad code'));
  });
  it('accepts a region row', () => {
    eq(checkMasterRow('region', { legacy_ref: 'R1', name: 'NCR' }).body, { name: 'NCR' });
  });
  it('checks a position row: level and boolean', () => {
    const ok = checkMasterRow('position', {
      legacy_ref: 'P1',
      name: 'Cook',
      level: 'staff',
      requires_ho_techval: 'FALSE',
    });
    eq(ok.body, { name: 'Cook', level: 'staff', requires_ho_techval: false });
    const bad = checkMasterRow('position', {
      legacy_ref: 'P1',
      name: 'Cook',
      level: 'boss',
      requires_ho_techval: 'maybe',
    });
    eq(bad.errors.map((e) => e.field).sort(), ['level', 'requires_ho_techval']);
  });
  it('checks a station row: validity rule', () => {
    eq(
      checkMasterRow('station', {
        legacy_ref: 'S1',
        name: 'Grill',
        certification_required: 'true',
        validity_months: '12',
      }).body,
      { name: 'Grill', certification_required: true, validity_months: 12 },
    );
    eq(
      checkMasterRow('station', { legacy_ref: 'S2', name: 'Prep', certification_required: 'false' })
        .body,
      { name: 'Prep', certification_required: false, validity_months: null },
    );
    eq(
      checkMasterRow('station', { legacy_ref: 'S3', name: 'Grill', certification_required: 'true' })
        .errors,
      [{ field: 'validity_months', code: 'REQUIRED' }],
    );
    eq(
      checkMasterRow('station', {
        legacy_ref: 'S3',
        name: 'Grill',
        certification_required: 'false',
        validity_months: 'x',
      }).errors,
      [{ field: 'validity_months', code: 'VALUE' }],
    );
  });
  it('checks a store row and returns its references', () => {
    const r = checkMasterRow('store', {
      legacy_ref: 'T1',
      name: 'Alpha',
      brand_code: 'FIG',
      location_type: 'Dine-in',
      region_name: 'NCR',
      date_opened: '2020-01-31',
      date_closed: '',
    });
    eq(r.errors, []);
    assert.equal(r.brandCode, 'FIG');
    assert.equal(r.regionName, 'NCR');
    const bad = checkMasterRow('store', {
      legacy_ref: 'T1',
      name: 'Alpha',
      brand_code: '',
      location_type: 'x',
      date_opened: '2020-02-01',
      date_closed: '2020-01-01',
    });
    assert.ok(bad.errors.some((e) => e.field === 'brand_code' && e.code === 'REQUIRED'));
    assert.ok(bad.errors.some((e) => e.field === 'date_closed' && e.code === 'RANGE'));
  });
  it('reads a blank legacy_ref as null', () => {
    assert.equal(checkMasterRow('region', { legacy_ref: '  ', name: 'NCR' }).legacyRef, null);
  });
});

describe('canonicalRowsText (S4)', () => {
  const a = { legacy_ref: 'R2', name: ' South ' };
  const b = { legacy_ref: 'R1', name: 'North' };
  it('does not depend on row order, spaces or extra columns', () => {
    assert.equal(
      canonicalRowsText('region', [a, b]),
      canonicalRowsText('region', [
        { ...b, extra: 'z' },
        { name: 'South', legacy_ref: ' R2' },
      ]),
    );
  });
  it('changes when a value changes', () => {
    assert.notEqual(
      canonicalRowsText('region', [a, b]),
      canonicalRowsText('region', [a, { ...b, name: 'Nort' }]),
    );
  });
  it('sorts by legacy_ref and uses contract column order', () => {
    assert.equal(canonicalRowsText('region', [a, b]), 'R1\u001fNorth\nR2\u001fSouth');
  });
});
