import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from './user-admin-rules.js';

// FS-21 T1: user administration rules (PERM-110, PERM-115, WF-012). Synthetic values only.

const REASON = 'Joined the T&D team.';
const paths = (r: { ok: boolean; fields?: { path: string; code: string }[] }): string[] =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);

test('checkCreateBody: a valid body passes and trims', () => {
  const r = rules.checkCreateBody({
    hr_employee_no: '950001',
    short_name: ' Synthetic One ',
    role_code: 'officer',
    reason: REASON,
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.shortName, 'Synthetic One');
    assert.equal(r.value.reason, REASON);
  }
});

test('checkCreateBody: reason is optional on create', () => {
  const r = rules.checkCreateBody({
    hr_employee_no: '950001',
    short_name: 'A',
    role_code: 'admin',
  });
  assert.equal(r.ok, true);
});

test('checkCreateBody: refuses store roles, unknown roles, bad employee numbers and unknown fields', () => {
  const r = rules.checkCreateBody({
    hr_employee_no: '95 0001',
    short_name: '',
    role_code: 'store_head',
    password: 'x',
  });
  assert.deepEqual(paths(r).sort(), [
    'hr_employee_no:FORMAT',
    'password:UNKNOWN_FIELD',
    'role_code:VALUE',
    'short_name:REQUIRED',
  ]);
});

test('checkCreateBody: refuses control characters, NUL included, in short_name and reason', () => {
  for (const c of ['\u0000', '\u0007', '\n', '\t', '\u001f', '\u007f'])
    assert.deepEqual(
      paths(
        rules.checkCreateBody({
          hr_employee_no: '950001',
          short_name: `Syn${c}thetic`,
          role_code: 'officer',
          reason: `Joined${c}the team.`,
        }),
      ),
      ['short_name:FORMAT', 'reason:FORMAT'],
    );
});

test('checkRoleBody and checkStatusBody: refuse control characters in the reason', () => {
  const reason = 'Moved\u0000 teams.';
  assert.deepEqual(paths(rules.checkRoleBody({ role_code: 'manager', reason, row_version: 1 })), [
    'reason:FORMAT',
  ]);
  assert.deepEqual(
    paths(rules.checkStatusBody({ status: 'deactivated', reason, row_version: 1 })),
    ['reason:FORMAT'],
  );
});

test('checkCreateBody: refuses a non-object body', () => {
  assert.equal(rules.checkCreateBody(null).ok, false);
  assert.equal(rules.checkCreateBody([]).ok, false);
});

test('checkRoleBody: needs role, reason 5 to 500 and row_version', () => {
  assert.equal(
    rules.checkRoleBody({ role_code: 'manager', reason: REASON, row_version: 1 }).ok,
    true,
  );
  assert.deepEqual(paths(rules.checkRoleBody({ role_code: 'x', reason: 'ab', row_version: 0 })), [
    'role_code:VALUE',
    'reason:LENGTH',
    'row_version:RANGE',
  ]);
});

test('checkStatusBody: status must be active or deactivated', () => {
  const ok = rules.checkStatusBody({ status: 'deactivated', reason: REASON, row_version: 2 });
  assert.equal(ok.ok, true);
  assert.deepEqual(
    paths(rules.checkStatusBody({ status: 'gone', reason: REASON, row_version: 2 })),
    ['status:VALUE'],
  );
});

test('canLoseAdmin: the last active Admin cannot be demoted or deactivated', () => {
  assert.equal(rules.canLoseAdmin(['USR-0001'], 'USR-0001'), false);
  assert.equal(rules.canLoseAdmin(['USR-0001', 'USR-0002'], 'USR-0001'), true);
  assert.equal(rules.canLoseAdmin(['USR-0001'], 'USR-0002'), true);
  assert.equal(rules.canLoseAdmin([], 'USR-0002'), true);
});

test('isSelf compares ids', () => {
  assert.equal(rules.isSelf('USR-0001', 'USR-0001'), true);
  assert.equal(rules.isSelf('USR-0001', 'USR-0002'), false);
});
