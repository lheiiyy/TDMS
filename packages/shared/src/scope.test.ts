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

import { filterInScope, inScope, scopeFor } from './scope.js';

test('own and stores scopes are valid only with their data', () => {
  assert.doesNotThrow(() => assertScope({ kind: 'own', userId: 'USR-0001' }));
  assert.doesNotThrow(() => assertScope({ kind: 'stores', locationIds: [] }));
  assert.doesNotThrow(() => assertScope({ kind: 'stores', locationIds: ['LOC-0001'] }));
  for (const bad of [
    { kind: 'own' },
    { kind: 'own', userId: '' },
    { kind: 'stores' },
    { kind: 'stores', locationIds: [''] },
    { kind: 'stores', locationIds: 'LOC-0001' },
    { kind: 'brand' },
  ])
    assert.throws(() => assertScope(bad), /scope|user id|location/i);
});

test('scopeFor builds the scope from the matrix scope kind and refuses what it cannot build', () => {
  assert.deepEqual(scopeFor('all', { userId: 'USR-0001' }), { kind: 'all' });
  assert.deepEqual(scopeFor('own', { userId: 'USR-0001' }), { kind: 'own', userId: 'USR-0001' });
  assert.deepEqual(scopeFor('stores', { userId: 'USR-0001', locationIds: ['LOC-0001'] }), {
    kind: 'stores',
    locationIds: ['LOC-0001'],
  });
  assert.throws(() => scopeFor('stores', { userId: 'USR-0001' }), /location ids/);
  assert.throws(() => scopeFor('brand', { userId: 'USR-0001' }), /not supported/);
  assert.throws(() => scopeFor('team', { userId: 'USR-0001' }), /not supported/);
  assert.throws(() => scopeFor('own', { userId: '' }), /user id/);
});

test('inScope and filterInScope agree with the scope', () => {
  const own = scopeFor('own', { userId: 'USR-0001' });
  assert.equal(inScope(own, { ownerId: 'USR-0001' }), true);
  assert.equal(inScope(own, { ownerId: 'USR-0002' }), false);
  assert.equal(inScope(own, {}), false);
  const stores = scopeFor('stores', { userId: 'USR-0001', locationIds: ['LOC-0001'] });
  assert.equal(inScope(stores, { locationId: 'LOC-0001' }), true);
  assert.equal(inScope(stores, { locationId: 'LOC-0002' }), false);
  assert.equal(inScope(stores, {}), false);
  assert.equal(inScope(SCOPE_ALL, {}), true);
  assert.equal(filterInScope(own, { userId: 'USR-0002' }), false);
  assert.equal(filterInScope(own, {}), true);
  assert.equal(filterInScope(stores, { locationIds: ['LOC-0001', 'LOC-0002'] }), false);
  assert.equal(filterInScope(stores, { locationIds: ['LOC-0001'] }), true);
  assert.equal(filterInScope(SCOPE_ALL, { userId: 'x', locationIds: ['y'] }), true);
});
