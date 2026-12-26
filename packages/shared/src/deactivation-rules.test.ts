// FS-36 T1: pure deactivation request rules (WF-008, WF-012). Synthetic values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, eligibility, type Refusal } from './deactivation-rules.js';

const ok = { subject_type: 'employee', subject_id: 'EMP-000001', reason: 'Resigned (test).' };

test('an employee and a user request are accepted', () => {
  assert.deepEqual(checkRequest(ok), {
    ok: true,
    value: { subjectType: 'employee', subjectId: 'EMP-000001', reason: 'Resigned (test).' },
  });
  assert.ok(checkRequest({ ...ok, subject_type: 'user', subject_id: 'USR-0001' }).ok);
});

test('the reason is trimmed and the subject list can be limited', () => {
  const r = checkRequest({ ...ok, reason: '  Test  ' });
  assert.ok(r.ok);
  assert.equal(r.value.reason, 'Test');
  const user = { ...ok, subject_type: 'user', subject_id: 'USR-0001' };
  assert.equal(checkRequest(user, ['employee']).ok, false);
});

test('bad input is refused with one problem per field', () => {
  const cases: Array<[unknown, number]> = [
    [{}, 3],
    [{ ...ok, subject_type: 'store' }, 1],
    [{ ...ok, subject_type: 7 }, 1],
    [{ ...ok, subject_id: 'EMP-1' }, 1],
    [{ ...ok, subject_type: 'user' }, 1],
    [{ ...ok, subject_id: 5 }, 1],
    [{ ...ok, reason: '   ' }, 1],
    [{ ...ok, reason: 'x'.repeat(501) }, 1],
    [{ ...ok, reason: 'a\u0000b' }, 1],
    [{ ...ok, extra: 1 }, 1],
    ['text', 3],
    [null, 3],
  ];
  for (const [input, n] of cases) {
    const r = checkRequest(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    if (!r.ok) assert.equal(r.fields.length, n, JSON.stringify(input));
  }
});

test('eligibility: self, not active, one pending, otherwise allowed', () => {
  const want: Array<[Parameters<typeof eligibility>[0], Refusal | null]> = [
    [{ isSelf: true, status: 'active', hasPending: false }, 'SELF'],
    [{ isSelf: false, status: 'deactivated', hasPending: false }, 'NOT_ACTIVE'],
    [{ isSelf: false, status: 'active', hasPending: true }, 'PENDING_EXISTS'],
    [{ isSelf: false, status: 'active', hasPending: false }, null],
  ];
  for (const [input, expected] of want) assert.equal(eligibility(input), expected);
});
