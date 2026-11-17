// ID kernel tests (FS-07, DATA-MODEL §2). Pure: no clock, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from './errors.js';
import { registry, format, parse, find } from './ids.js';

const DATE = '2026-03-15';

test('prefix clash: no two registry entries share a prefix', () => {
  const seen = new Set<string>();
  for (const e of registry) {
    assert.ok(!seen.has(e.prefix), 'duplicate prefix ' + e.prefix);
    seen.add(e.prefix);
  }
  assert.ok(registry.length >= 60);
});

test('registry rows are well formed and frozen', () => {
  assert.ok(Object.isFrozen(registry));
  for (const e of registry) {
    assert.match(e.prefix, /^[A-Z]{3,4}$/);
    assert.ok(['none', 'full', 'short'].includes(e.year));
    assert.ok(Number.isInteger(e.width) && e.width >= 4 && e.width <= 8);
    assert.ok(
      e.source === 'stated' || e.source === 'decided on #55' || e.source === 'decided on #81',
    );
  }
});

test('every registry entry round-trips (first number, a middle number, the largest)', () => {
  for (const e of registry) {
    const max = 10 ** e.width - 1;
    for (const n of [1, 42, max]) {
      const id = format(e.prefix, n, DATE);
      const p = parse(id);
      assert.equal(p.entity, e.prefix);
      assert.equal(p.number, n);
      assert.equal(p.year, e.year === 'none' ? null : 2026);
    }
  }
});

test('formats stated in DATA-MODEL §2', () => {
  const cases: Array<[string, number, string]> = [
    ['PER', 1, 'PER-000001'],
    ['EMP', 1, 'EMP-000001'],
    ['FIL', 1, 'FIL-000001'],
    ['RST', 1, 'RST-000001'],
    ['AUD', 1, 'AUD-000001'],
    ['USR', 1, 'USR-0001'],
    ['LOC', 1, 'LOC-0001'],
    ['DLG', 1, 'DLG-0001'],
    ['BAT', 1, 'BAT-2026-0001'],
    ['TRN', 1, 'TRN-2026-0001'],
    ['TLE', 1, 'TLE-2026-0001'],
    ['CAP', 1, 'CAP-2026-0001'],
    ['SES', 1, 'SES-2026-0001'],
    ['ASM', 1, 'ASM-2026-000001'],
    ['TST', 1, 'TST-2026-000001'],
    ['CRT', 1, 'CRT-2026-000001'],
    ['VAL', 1, 'VAL-2026-000001'],
    ['VIS', 1, 'VIS-2026-000001'],
    ['TEMP', 1, 'TEMP-26-0001'],
    ['UNF', 1, 'UNF-2026-0001'],
    ['MEM', 1, 'MEM-2026-0001'],
    ['HIS', 1, 'HIS-00000001'],
  ];
  for (const [prefix, n, expected] of cases) assert.equal(format(prefix, n, DATE), expected);
});

test('the year comes from the date argument, never hard-coded', () => {
  assert.equal(format('BAT', 7, '2031-12-31'), 'BAT-2031-0007');
  assert.equal(format('TEMP', 7, '2031-12-31'), 'TEMP-31-0007');
  assert.equal(parse('BAT-2031-0007').year, 2031);
  assert.equal(parse('TEMP-31-0007').year, 2031);
});

test('a date is ignored for a format without a year', () => {
  assert.equal(format('PER', 5), 'PER-000005');
  assert.equal(format('PER', 5, DATE), 'PER-000005');
});

test('widths decided on #55 are listed and checked', () => {
  const decided = registry.filter((e) => e.source === 'decided on #55');
  const byPrefix = (p: string) => decided.find((e) => e.prefix === p);
  assert.deepEqual(
    ['UNF', 'MEM'].map((p) => [byPrefix(p)?.year, byPrefix(p)?.width]),
    [
      ['full', 4],
      ['full', 4],
    ],
  );
  assert.deepEqual([byPrefix('HIS')?.year, byPrefix('HIS')?.width], ['none', 8]);
  for (const p of ['BRD', 'REG', 'POS', 'STN', 'PRG', 'LKP', 'CMP'])
    assert.deepEqual([byPrefix(p)?.year, byPrefix(p)?.width], ['none', 4], p);
  for (const p of [
    'NTF',
    'EML',
    'AIL',
    'IMP',
    'IMR',
    'SAT',
    'SFA',
    'ASG',
    'PAL',
    'TLX',
    'TLO',
    'SET',
    'HOL',
    'RPM',
    'ULC',
    'SPL',
    'SPB',
    'SCM',
    'TDU',
    'MTP',
  ])
    assert.deepEqual([byPrefix(p)?.year, byPrefix(p)?.width], ['none', 6], p);
  // Widths stated in §2 are kept exactly.
  for (const [p, w] of [
    ['AUD', 6],
    ['DLG', 4],
    ['PER', 6],
    ['USR', 4],
    ['ASM', 6],
    ['CAP', 4],
  ] as const) {
    const e = find(p);
    assert.equal(e?.source, 'stated', p);
    assert.equal(e?.width, w, p);
  }
  assert.ok(decided.length > 30);
});

test('overflow raises a typed VALIDATION error from the errors module', () => {
  for (const [prefix, n] of [
    ['USR', 10000],
    ['PER', 1000000],
    ['BAT', 10000],
    ['HIS', 100000000],
  ] as const) {
    assert.throws(
      () => format(prefix, n, DATE),
      (e: unknown) => e instanceof AppError && e.code === 'VALIDATION' && /width/i.test(e.message),
    );
  }
  assert.equal(format('USR', 9999), 'USR-9999');
});

test('format rejects bad input with VALIDATION', () => {
  const bad = (fn: () => unknown) =>
    assert.throws(fn, (e: unknown) => e instanceof AppError && e.code === 'VALIDATION');
  bad(() => format('ZZZ', 1));
  bad(() => format('PER', 0));
  bad(() => format('PER', -1));
  bad(() => format('PER', 1.5));
  bad(() => format('PER', Number.NaN));
  bad(() => format('PER', '1' as unknown as number));
  bad(() => format('BAT', 1));
  bad(() => format('BAT', 1, 'not-a-date'));
  bad(() => format('BAT', 1, '2026-02-30'));
  bad(() => format('TEMP', 1));
});

test('parse is strict', () => {
  const bad = (s: unknown) =>
    assert.throws(
      () => parse(s as string),
      (e: unknown) => e instanceof AppError && e.code === 'VALIDATION',
    );
  for (const s of [
    '',
    'PER',
    'PER-',
    'PER-1',
    'PER-00001',
    'PER-0000001',
    'per-000001',
    'PER-00000a',
    'PER-2026-000001',
    'BAT-0001',
    'BAT-26-0001',
    'BAT-2026-001',
    'TEMP-2026-0001',
    'TEMP-26-001',
    'ZZZ-000001',
    'PER-000001 ',
    ' PER-000001',
    'PER-000000',
    'BAT-2026-0000',
    'BAT-0000-0001',
  ])
    bad(s);
  bad(null);
  bad(42);
  bad(undefined);
});

test('parse returns a plain value', () => {
  assert.deepEqual(parse('ASM-2026-000123'), { entity: 'ASM', year: 2026, number: 123 });
  assert.deepEqual(parse('PER-000009'), { entity: 'PER', year: null, number: 9 });
  assert.deepEqual(parse('TEMP-26-0012'), { entity: 'TEMP', year: 2026, number: 12 });
});

test('FS-12 bundle prefixes: SBV and SBM, 6 digits, no year (issue #81)', () => {
  for (const p of ['SBV', 'SBM']) {
    const e = find(p);
    assert.deepEqual([e?.year, e?.width, e?.source], ['none', 6, 'decided on #81'], p);
  }
  assert.equal(format('SBV', 1), 'SBV-000001');
  assert.equal(format('SBM', 999999), 'SBM-999999');
  assert.deepEqual(parse('SBV-000042'), { entity: 'SBV', year: null, number: 42 });
  assert.throws(() => format('SBM', 1000000), AppError);
  assert.throws(() => parse('SBV-2026-000001'), AppError);
  assert.equal(registry.filter((e) => e.source === 'decided on #81').length, 2);
});
