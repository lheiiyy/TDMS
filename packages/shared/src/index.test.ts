import test from 'node:test';
import assert from 'node:assert/strict';
import { isHealthResponse } from './index.js';

test('isHealthResponse accepts exactly { status: "ok" }', () => {
  assert.equal(isHealthResponse({ status: 'ok' }), true);
});

test('isHealthResponse rejects anything else, including extra keys', () => {
  for (const bad of [
    null,
    undefined,
    'ok',
    1,
    {},
    { status: 'down' },
    { status: 'ok', version: '1' },
  ]) {
    assert.equal(isHealthResponse(bad), false);
  }
});
