// Validation kernel (slice 1-002, ARCHITECTURE pipeline step 7, API-CONTRACT §2.2 and §3). Schema in, `fields` list out.
// A message never echoes a submitted value: a field entry is {path, code, message} with fixed text per code.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as ValidateNs from './validate.js';
import * as EnvelopeNs from './envelope.js';

// The vectors deliberately pass wrong types to prove the kernel refuses them, so the module is used through a loose view.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = Record<string, any>;
const V = ValidateNs as Loose;
const Envelope = EnvelopeNs as Loose;

const run = (input: unknown, schema: unknown, opts?: unknown) => V.run(input, schema, opts);
const obj = (fields: unknown) => ({ type: 'object', fields: fields });
const codes = (r: Loose) => r.fields.map((f: Loose) => f.path + ':' + f.code);

test('validate: a valid object passes and returns only the declared fields, unchanged', () => {
  const schema = obj({
    name: { type: 'text', required: true, max: 20 },
    age: { type: 'int', min: 0, max: 120 },
    active: { type: 'bool' },
  });
  const input = { name: 'Juan Luna', age: 35, active: true };
  const r = run(input, schema);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, input);
  assert.notEqual(r.value, input, 'a new object is returned; the input is never changed');
});

test('validate: required fields are reported by path; optional ones may be absent and are not added', () => {
  const schema = obj({ a: { type: 'text', required: true }, b: { type: 'text' } });
  const r = run({}, schema);
  assert.equal(r.ok, false);
  assert.deepEqual(codes(r), ['a:REQUIRED']);
  const ok = run({ a: 'x' }, schema);
  assert.deepEqual(ok.value, { a: 'x' });
  assert.equal('b' in ok.value, false);
});

test('API-006: an unknown field is refused with VALIDATION fields (UNKNOWN_FIELD), at every level', () => {
  const schema = obj({
    a: { type: 'text' },
    nested: obj({ x: { type: 'int' } }),
    rows: { type: 'list', items: obj({ y: { type: 'int' } }) },
  });
  const r = run(
    { a: 'ok', extra: 1, nested: { x: 1, z: 2 }, rows: [{ y: 1 }, { y: 2, w: 3 }] },
    schema,
  );
  assert.equal(r.ok, false);
  assert.deepEqual(codes(r).sort(), [
    'extra:UNKNOWN_FIELD',
    'nested.z:UNKNOWN_FIELD',
    'rows[1].w:UNKNOWN_FIELD',
  ]);
});

test('validate: a value of the wrong type is TYPE, and null is refused unless the field is nullable (null clears, absent leaves)', () => {
  const schema = obj({
    a: { type: 'text' },
    b: { type: 'text', nullable: true },
    c: { type: 'int', nullable: true },
  });
  assert.deepEqual(codes(run({ a: 5 }, schema)), ['a:TYPE']);
  assert.deepEqual(codes(run({ a: null }, schema)), ['a:TYPE']);
  const ok = run({ b: null, c: null }, schema);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { b: null, c: null });
  assert.deepEqual(
    codes(run({ a: null }, obj({ a: { type: 'text', required: true } }))),
    ['a:REQUIRED'],
    'null for a required field counts as missing',
  );
});

test('validate: patch mode does not require fields, and keeps absent apart from null', () => {
  const schema = obj({ a: { type: 'text', required: true }, b: { type: 'text', nullable: true } });
  const r = run({ b: null }, schema, { patch: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { b: null });
  assert.deepEqual(codes(run({ a: null }, schema, { patch: true })), ['a:TYPE']);
});

test('validate: text length is counted in characters and capped at 50,000', () => {
  const schema = obj({ t: { type: 'text', min: 2, max: 5 } });
  assert.equal(run({ t: 'ab' }, schema).ok, true);
  assert.deepEqual(codes(run({ t: 'a' }, schema)), ['t:LENGTH']);
  assert.deepEqual(codes(run({ t: 'abcdef' }, schema)), ['t:LENGTH']);
  const wide = obj({ t: { type: 'text' } });
  assert.equal(run({ t: 'x'.repeat(50000) }, wide).ok, true);
  assert.deepEqual(codes(run({ t: 'x'.repeat(50001) }, wide)), ['t:LENGTH']);
  assert.throws(() => run({}, obj({ t: { type: 'text', max: 50001 } })), /schema/i);
});

test('validate: text pattern gives FORMAT', () => {
  const schema = obj({ id: { type: 'text', pattern: /^\d{1,10}$/ } });
  assert.equal(run({ id: '0001234' }, schema).ok, true);
  assert.deepEqual(codes(run({ id: '12a' }, schema)), ['id:FORMAT']);
});

test('API-020: text that looks numeric stays text, unchanged; a number is not accepted for text', () => {
  const schema = obj({ hr: { type: 'text' }, batch: { type: 'text' }, mobile: { type: 'text' } });
  const input = { hr: '0012345', batch: '9E-26', mobile: '09171234567' };
  const r = run(input, schema);
  assert.deepEqual(r.value, input);
  assert.equal(r.value.batch, '9E-26');
  assert.deepEqual(codes(run({ hr: 12345 }, schema)), ['hr:TYPE']);
  assert.deepEqual(codes(run({ batch: 9e-26 }, schema)), ['batch:TYPE']);
});

test('API-020: dates are yyyy-mm-dd and timestamps are ISO-8601 UTC with Z', () => {
  const schema = obj({ d: { type: 'date' }, ts: { type: 'timestamp' } });
  assert.equal(run({ d: '2026-10-19', ts: '2026-10-19T03:25:10.964Z' }, schema).ok, true);
  for (const d of ['2026-02-30', '19/10/2026', '2026-10-19T00:00:00.000Z', 20261019, true]) {
    assert.equal(run({ d: d }, schema).ok, false, String(d));
  }
  assert.deepEqual(codes(run({ d: '2026-02-30' }, schema)), ['d:FORMAT']);
  assert.deepEqual(codes(run({ d: 20261019 }, schema)), ['d:TYPE']);
  for (const ts of ['2026-10-19T03:25:10Z', '2026-10-19T03:25:10.964+08:00', '2026-10-19']) {
    assert.deepEqual(codes(run({ ts: ts }, schema)), ['ts:FORMAT'], ts);
  }
});

test('validate: int and number check type and range (RANGE), without coercing strings', () => {
  const schema = obj({
    n: { type: 'int', min: 1, max: 10 },
    g: { type: 'number', min: 0, max: 100 },
  });
  assert.equal(run({ n: 1, g: 87.5 }, schema).ok, true);
  assert.deepEqual(codes(run({ n: 0 }, schema)), ['n:RANGE']);
  assert.deepEqual(codes(run({ n: 11 }, schema)), ['n:RANGE']);
  assert.deepEqual(codes(run({ n: 1.5 }, schema)), ['n:TYPE']);
  assert.deepEqual(codes(run({ n: '5' }, schema)), ['n:TYPE']);
  assert.deepEqual(codes(run({ g: 101 }, schema)), ['g:RANGE']);
  for (const bad of [NaN, Infinity, -Infinity])
    assert.deepEqual(codes(run({ g: bad }, schema)), ['g:TYPE']);
});

test('validate: bool is strict, enum must match exactly (ENUM)', () => {
  const schema = obj({
    b: { type: 'bool' },
    e: { type: 'enum', values: ['CORPORATE', 'FRANCHISE'] },
  });
  assert.equal(run({ b: false, e: 'CORPORATE' }, schema).ok, true);
  assert.deepEqual(codes(run({ b: 'true' }, schema)), ['b:TYPE']);
  assert.deepEqual(codes(run({ e: 'corporate' }, schema)), ['e:ENUM']);
  assert.deepEqual(codes(run({ e: 3 }, schema)), ['e:TYPE']);
});

test('validate: lists check the item schema, the item count, and give paths with the index', () => {
  const schema = obj({ ids: { type: 'list', min: 1, max: 3, items: { type: 'int', min: 1 } } });
  assert.equal(run({ ids: [1, 2, 3] }, schema).ok, true);
  assert.deepEqual(codes(run({ ids: [] }, schema)), ['ids:LENGTH']);
  assert.deepEqual(codes(run({ ids: [1, 2, 3, 4] }, schema)), ['ids:LENGTH']);
  assert.deepEqual(codes(run({ ids: [1, 0, 'x'] }, schema)), ['ids[1]:RANGE', 'ids[2]:TYPE']);
  assert.deepEqual(codes(run({ ids: 'x' }, schema)), ['ids:TYPE']);
});

test('validate: the top-level input must be a plain object', () => {
  const schema = obj({ a: { type: 'text' } });
  for (const bad of [null, undefined, [], 'x', 5, () => 1])
    assert.deepEqual(codes(run(bad, schema)), ['$:TYPE']);
});

test('validate: messages never echo the submitted value; only fixed text is returned', () => {
  const secret = 'S3cr3t-Value-ZZZ-1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  const schema = obj({
    t: { type: 'text', max: 5 },
    n: { type: 'int' },
    e: { type: 'enum', values: ['A'] },
    d: { type: 'date' },
    p: { type: 'text', pattern: /^x$/ },
  });
  const r = run({ t: secret, n: secret, e: secret, d: secret, p: secret }, schema);
  assert.equal(r.ok, false);
  assert.equal(r.fields.length, 5);
  assert.doesNotMatch(JSON.stringify(r), /S3cr3t|1AbCdEf/);
  for (const f of r.fields) {
    assert.deepEqual(Object.keys(f).sort(), ['code', 'message', 'path']);
    assert.match(f.message, /^[A-Z][A-Za-z ,.]*\.$/);
  }
});

test('validate: a hostile unknown key is reported with a cleaned, shortened path, not echoed raw', () => {
  const key = 'secret=' + 'Z'.repeat(200) + '\n<script>';
  const r = run({ [key]: 1 }, obj({ a: { type: 'text' } }));
  assert.equal(r.fields.length, 1);
  assert.equal(r.fields[0].code, 'UNKNOWN_FIELD');
  assert.ok(r.fields[0].path.length <= 48);
  assert.doesNotMatch(r.fields[0].path, /[\n<>=]/);
});

test('validate: __proto__, constructor and prototype are refused at every nesting level', () => {
  const schema = obj({
    a: { type: 'text' },
    nested: obj({ deeper: obj({ x: { type: 'int' } }) }),
    rows: { type: 'list', items: obj({ y: { type: 'int' } }) },
  });
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const top = JSON.parse('{"' + key + '": {"polluted": true}}');
    const nested = JSON.parse('{"nested": {"deeper": {"' + key + '": 1}}}');
    const inList = JSON.parse('{"rows": [{"y": 1}, {"' + key + '": 1}]}');
    for (const [name, input] of [
      ['top', top],
      ['nested', nested],
      ['list item', inList],
    ]) {
      const r = run(input, schema);
      assert.equal(r.ok, false, key + ' at ' + name);
      assert.ok(
        r.fields.every((f: Loose) => f.code === 'UNKNOWN_FIELD'),
        key + ' at ' + name,
      );
    }
  }
  assert.equal(({} as Loose).polluted, undefined);
  assert.equal((Object.prototype as Loose).polluted, undefined);
});

test('validate: a schema may not declare a field called __proto__, constructor or prototype', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const fields = {};
    Object.defineProperty(fields, key, { value: { type: 'text' }, enumerable: true });
    assert.throws(() => run({}, { type: 'object', fields: fields }), /schema/i, key);
  }
});

test('validate: inherited properties are not read as input (toString, hasOwnProperty)', () => {
  const r = run({}, obj({ toString: { type: 'text', required: true } }));
  assert.deepEqual(codes(r), ['toString:REQUIRED']);
});

test('validate: a bad schema is a programming error and throws a plain Error, never an AppError result', () => {
  assert.throws(() => run({}, null), /schema/i);
  assert.throws(() => run({}, { type: 'object' }), /schema/i);
  assert.throws(() => run({}, obj({ a: { type: 'weird' } })), /schema/i);
  assert.throws(() => run({}, obj({ a: { type: 'enum' } })), /schema/i);
  assert.throws(() => run({}, obj({ a: { type: 'list' } })), /schema/i);
});

test('validate: the number of reported fields is bounded', () => {
  const fields: Loose = {};
  for (let i = 0; i < 80; i++) fields['f' + i] = { type: 'text', required: true };
  const r = run({}, obj(fields));
  assert.equal(r.ok, false);
  assert.equal(r.fields.length, 50);
});

test('validate: toError turns a failed result into a VALIDATION AppError carrying the fields', () => {
  const r = run({}, obj({ a: { type: 'text', required: true } }));
  const e = V.toError(r);
  assert.equal(e.code, 'VALIDATION');
  assert.deepEqual(e.details.fields, r.fields);
  assert.equal(V.toError({ ok: true, value: {} }), null);
});

test('field codes: every code from Envelope.validateRequest and Validate.run is in the one shared list (Envelope.FIELD_CODES)', () => {
  const allowed = new Set(Envelope.FIELD_CODES);
  assert.deepEqual([...Envelope.FIELD_CODES].sort(), [
    'ENUM',
    'FORMAT',
    'LENGTH',
    'RANGE',
    'REQUIRED',
    'TYPE',
    'UNKNOWN_FIELD',
    'VALUE',
  ]);
  const seen = new Set<string>();
  const take = (fields: Loose[]) =>
    fields.forEach((f) => {
      seen.add(f.code);
      assert.ok(allowed.has(f.code), 'not in the shared list: ' + f.code);
    });

  // Envelope.validateRequest: bad shape, missing fields, wrong version, bad formats, unknown fields.
  const RID = '123e4567-e89b-42d3-a456-426614174000';
  const requests = [
    null,
    [],
    {},
    { v: 2, build: 'b', rid: RID, method: 'a.b', params: {} },
    {
      v: 1,
      build: '',
      rid: 'x',
      method: 'nope',
      params: [],
      token: 5,
      reason: 5,
      client_ref: 'x',
      extra: 1,
    },
  ];
  for (const r of requests) {
    const res = Envelope.validateRequest(r);
    assert.equal(res.ok, false);
    take(res.fields);
  }

  // Validate.run: one input that produces each of its codes.
  const schema = obj({
    req: { type: 'text', required: true },
    t: { type: 'int' },
    f: { type: 'date' },
    len: { type: 'text', max: 1 },
    rng: { type: 'int', max: 1 },
    en: { type: 'enum', values: ['A'] },
    items: { type: 'list', max: 1, items: { type: 'int' } },
  });
  const res = V.run(
    { t: 'x', f: '2026-02-30', len: 'ab', rng: 5, en: 'Z', items: [1, 2], extra: 1 },
    schema,
  );
  take(res.fields);

  for (const code of [
    'REQUIRED',
    'TYPE',
    'UNKNOWN_FIELD',
    'FORMAT',
    'VALUE',
    'LENGTH',
    'RANGE',
    'ENUM',
  ])
    assert.ok(seen.has(code), 'the test never produced ' + code);
});
