// FS-24 T1: pure rules of the reassignment queue.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  checkCloseRequest,
  checkListQuery,
  checkOpenItem,
  checkReassignRequest,
  resolutionOf,
} from './queue-rules.js';

const paths = (r: { ok: boolean; fields?: { path: string; code: string }[] }): string[] =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);

test('only Queued can move, and only to Reassigned or Closed', () => {
  assert.equal(canTransition('Queued', 'Reassigned'), true);
  assert.equal(canTransition('Queued', 'Closed'), true);
  assert.equal(canTransition('Queued', 'Queued'), false);
  assert.equal(canTransition('Reassigned', 'Closed'), false);
  assert.equal(canTransition('Closed', 'Reassigned'), false);
});

test('checkOpenItem needs source, previous owner and reason', () => {
  const ok = checkOpenItem({
    source_type: 'capar',
    source_id: 'CAP-1',
    previous_owner: 'USR-000001',
    reason: ' deactivated ',
  });
  assert.equal(ok.ok && ok.value.reason, 'deactivated');
  assert.deepEqual(paths(checkOpenItem({})).sort(), [
    'previous_owner:REQUIRED',
    'reason:REQUIRED',
    'source_id:REQUIRED',
    'source_type:REQUIRED',
  ]);
  assert.deepEqual(
    paths(
      checkOpenItem({ source_type: 'Bad Type', source_id: 'a', previous_owner: 'b', reason: 'r' }),
    ),
    ['source_type:FORMAT'],
  );
});

test('checkReassignRequest needs a new assignee; the remark is optional', () => {
  const ok = checkReassignRequest({ row_version: 1, new_assignee: 'USR-000002' });
  assert.deepEqual(ok.ok && ok.value, { rowVersion: 1, newAssignee: 'USR-000002', remark: null });
  const withRemark = checkReassignRequest({
    row_version: 1,
    new_assignee: 'USR-000002',
    remark: ' ok ',
  });
  assert.equal(withRemark.ok && withRemark.value.remark, 'ok');
  assert.deepEqual(paths(checkReassignRequest({ row_version: 1 })), ['new_assignee:REQUIRED']);
  assert.deepEqual(paths(checkReassignRequest({ new_assignee: 'x' })), ['row_version:REQUIRED']);
  assert.deepEqual(
    paths(checkReassignRequest({ row_version: 1, new_assignee: 'x', status: 'Closed' })),
    ['status:UNKNOWN_FIELD'],
  );
});

test('checkCloseRequest needs a reason', () => {
  assert.deepEqual(paths(checkCloseRequest({ row_version: 1, reason: '  ' })), ['reason:REQUIRED']);
  const ok = checkCloseRequest({ row_version: 3, reason: ' no longer needed ' });
  assert.deepEqual(ok.ok && ok.value, { rowVersion: 3, reason: 'no longer needed' });
});

test('checkListQuery accepts a status filter and refuses an unknown one', () => {
  const ok = checkListQuery({ status: 'Queued', limit: '10' });
  assert.deepEqual(ok.ok && [ok.value.status, ok.value.limit], ['Queued', 10]);
  assert.deepEqual(paths(checkListQuery({ status: 'Done' })), ['status:VALUE']);
  assert.deepEqual(paths(checkListQuery({ owner: 'x' })), ['owner:UNKNOWN_FIELD']);
});

test('resolutionOf', () => {
  assert.equal(resolutionOf('Reassigned'), 'reassigned');
  assert.equal(resolutionOf('Closed'), 'closed');
});
