// Scope tests (FS-09 PR 3). Pure: no clock, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertScope, SCOPE_ALL } from './scope.js';

test('the explicit all scope is accepted and frozen', () => {
  assert.doesNotThrow(() => assertScope(SCOPE_ALL));
  assert.ok(Object.isFrozen(SCOPE_ALL));
});

test('a missing, empty or unknown scope is refused', () => {
  for (const bad of [undefined, null, {}, 'all', 1, { kind: 'own' }, { kind: '' }])
    assert.throws(() => assertScope(bad), /scope/i);
});
