import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, validateAllowlist } from './audit-exceptions.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(join(here, 'fixtures', 'audit', name), 'utf8');

const TODAY = '2026-11-20';
const entry = () => ({
  id: 'GHSA-fc5q-39xc-vjpf',
  package: 'picomatch',
  reason: 'Dev tools only; no patched release; ReDoS.',
  decision: 'D086',
  added: '2026-11-18',
  expires: '2026-12-18',
});
const run = (over = {}) =>
  evaluate({
    full: fixture('full-picomatch.json'),
    prod: fixture('prod-clean.json'),
    allowlist: [entry()],
    today: TODAY,
    ...over,
  });
const text = (result) => result.failures.join('\n');

test('the allowlisted advisory is ignored, including package rows high only through it', () => {
  const r = run();
  assert.deepEqual(r.failures, []);
  assert.equal(r.ok, true);
  assert.equal(r.ignored.length, 1);
  assert.deepEqual(r.ignored[0], {
    id: 'GHSA-fc5q-39xc-vjpf',
    package: 'picomatch',
    severity: 'high',
    reason: 'Dev tools only; no patched release; ReDoS.',
    decision: 'D086',
    expires: '2026-12-18',
  });
});

test('a moderate advisory does not fail', () => {
  const r = run();
  assert.equal(r.ok, true);
  assert.doesNotMatch(text(r), /GHSA-g3hv-75wg-m249/);
});

test('another high advisory fails', () => {
  const r = run({ full: fixture('full-other-high.json') });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.match(text(r), /GHSA-35jh-r3h4-6jhm \(lodash, high\): not covered by the allowlist/);
});

test('a critical advisory fails', () => {
  const r = run({ full: fixture('full-critical.json') });
  assert.equal(r.ok, false);
  assert.match(text(r), /GHSA-fjxv-7rqg-78g4 \(form-data, critical\): not covered/);
});

test('the entry applies on its expiry day and fails from the next day, naming it', () => {
  assert.equal(run({ today: '2026-12-18' }).ok, true);
  const r = run({ today: '2026-12-19' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.ignored, []);
  assert.match(
    text(r),
    /GHSA-fc5q-39xc-vjpf \(picomatch, high\): allowlist entry expired on 2026-12-18/,
  );
});

test('an allowlisted id in the production report fails', () => {
  const r = run({ prod: fixture('prod-picomatch.json') });
  assert.equal(r.ok, false);
  assert.match(
    text(r),
    /GHSA-fc5q-39xc-vjpf \(picomatch\): allowlisted but found in the production/,
  );
});

test('a stale entry fails', () => {
  const r = run({ full: fixture('full-no-picomatch.json') });
  assert.equal(r.ok, false);
  assert.match(text(r), /GHSA-fc5q-39xc-vjpf \(picomatch\): stale allowlist entry/);
});

test('an unreadable audit report fails', () => {
  assert.match(text(run({ full: 'npm ERR! network' })), /full audit report: not a readable/);
  assert.match(text(run({ prod: '' })), /production audit report: not a readable/);
  assert.match(text(run({ full: '{"error":{"code":"ENOAUDIT"}}' })), /full audit report/);
});

test('an invalid today fails', () => {
  assert.match(text(run({ today: '2026-13-01' })), /today: not a valid/);
});

test('raw allowlist text is accepted', () => {
  assert.equal(run({ allowlist: JSON.stringify([entry()]) }).ok, true);
});

const malformed = [
  ['bad JSON', '[{"id": ', /not valid JSON/],
  ['not an array', JSON.stringify(entry()), /not a JSON array/],
  ['an entry that is not an object', ['GHSA-fc5q-39xc-vjpf'], /entry 1: not an object/],
  ['a missing field', [{ ...entry(), reason: undefined }], /"reason" is missing or empty/],
  ['an empty field', [{ ...entry(), decision: '  ' }], /"decision" is missing or empty/],
  ['a bad id', [{ ...entry(), id: 'GHSA-FC5Q-39XC-VJPF' }], /id is not of the form/],
  ['a CVE id', [{ ...entry(), id: 'CVE-2026-12345' }], /id is not of the form/],
  ['a bad date', [{ ...entry(), added: '2026-02-30' }], /"added" is not a valid/],
  ['a bad date format', [{ ...entry(), expires: '18/12/2026' }], /"expires" is not a valid/],
  ['an expiry over 30 days', [{ ...entry(), expires: '2026-12-19' }], /more than 30 days/],
  ['an expiry before added', [{ ...entry(), expires: '2026-11-17' }], /before "added"/],
  ['a duplicate id', [entry(), entry()], /duplicate id GHSA-fc5q-39xc-vjpf/],
  [
    'an added date later than today',
    [{ ...entry(), added: '2026-11-21', expires: '2026-12-18' }],
    /"added" \(2026-11-21\) is later than today \(2026-11-20\)/,
  ],
];
for (const [name, allowlist, pattern] of malformed) {
  test(`a malformed allowlist fails as a whole: ${name}`, () => {
    const r = run({ allowlist });
    assert.equal(r.ok, false);
    assert.match(text(r), pattern);
    // Never applied in part: the picomatch advisory is not ignored either.
    assert.deepEqual(r.ignored, []);
    assert.match(text(r), /GHSA-fc5q-39xc-vjpf \(picomatch, high\): not covered/);
  });
}

test('an added date equal to today is accepted', () => {
  assert.equal(run({ today: '2026-11-18' }).ok, true);
  assert.deepEqual(validateAllowlist([entry()], '2026-11-18'), []);
  assert.match(validateAllowlist([entry()], '2026-11-17').join('\n'), /later than today/);
});

test('a severity in a different case fails closed, naming the advisory', () => {
  const r = run({ full: fixture('full-severity-case.json') });
  assert.equal(r.ok, false);
  assert.equal(r.failures.length, 1);
  assert.match(text(r), /GHSA-35jh-r3h4-6jhm \(lodash\): unrecognised severity "High"/);
});

test('a missing severity fails closed', () => {
  const r = run({ full: fixture('full-severity-missing.json') });
  assert.equal(r.ok, false);
  assert.match(text(r), /GHSA-35jh-r3h4-6jhm \(lodash\): unrecognised severity "missing"/);
});

test('a non-standard severity fails even when the id is allowlisted', () => {
  const full = JSON.parse(fixture('full-picomatch.json'));
  full.vulnerabilities.picomatch.via[0].severity = 'severe';
  const r = run({ full });
  assert.equal(r.ok, false);
  assert.deepEqual(r.ignored, []);
  assert.match(text(r), /GHSA-fc5q-39xc-vjpf \(picomatch\): unrecognised severity "severe"/);
});

test('an allowlisted id in a different package fails', () => {
  const r = run({ full: fixture('full-picomatch-other-package.json') });
  assert.equal(r.ok, false);
  assert.deepEqual(r.ignored, []);
  assert.match(
    text(r),
    /GHSA-fc5q-39xc-vjpf \(micromatch, high\): allowlist entry names package "picomatch" but the advisory is in "micromatch"/,
  );
});

test('an expiry exactly 30 days after added is accepted', () => {
  assert.deepEqual(
    validateAllowlist([{ ...entry(), added: '2026-11-18', expires: '2026-12-18' }]),
    [],
  );
});

test('the real tools/audit-exceptions.json is well formed and has the one D086 entry', () => {
  const raw = readFileSync(join(here, 'audit-exceptions.json'), 'utf8');
  assert.deepEqual(validateAllowlist(raw), []);
  const list = JSON.parse(raw);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'GHSA-fc5q-39xc-vjpf');
  assert.equal(list[0].package, 'picomatch');
  assert.equal(list[0].decision, 'D086');
  assert.equal(list[0].added, '2026-11-18');
  assert.equal(list[0].expires, '2026-12-18');
  const r = evaluate({
    full: fixture('full-picomatch.json'),
    prod: fixture('prod-clean.json'),
    allowlist: raw,
    today: '2026-11-18',
  });
  assert.equal(r.ok, true);
  assert.equal(r.ignored.length, 1);
});
