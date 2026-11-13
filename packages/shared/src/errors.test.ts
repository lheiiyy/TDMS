// Error model (slice 1-002, API-CONTRACT §4 and ARCHITECTURE §15). Only a real AppError is trusted; everything else is SERVER.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as ErrorsNs from './errors.js';
import * as EnvelopeNs from './envelope.js';

// The vectors deliberately pass wrong types to prove the kernel refuses them, so the module is used through a loose view.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = Record<string, any>;
const Errors = ErrorsNs as Loose;
const Envelope = EnvelopeNs as Loose;

test('errors: one factory per API-CONTRACT §4 code, each an AppError with that code', () => {
  const made = {
    AUTH_FAILED: Errors.authFailed(),
    AUTH_LOCKED: Errors.authLocked(900),
    AUTH_REQUIRED: Errors.authRequired(),
    SESSION_EXPIRED: Errors.sessionExpired(),
    FORBIDDEN: Errors.forbidden(),
    NOT_IN_SCOPE: Errors.notInScope(),
    NOT_FOUND: Errors.notFound(),
    VALIDATION: Errors.validation([{ path: 'a', code: 'REQUIRED', message: 'Required.' }]),
    CONFLICT: Errors.conflict({
      row_version: 3,
      updated_by_name: 'X',
      updated_at: '2026-10-10T00:00:00.000Z',
    }),
    LOCKED: Errors.locked('RULE-001'),
    BLOCKED_BY_RULE: Errors.blockedByRule('RULE-065'),
    CONFIG_MISSING: Errors.configMissing(),
    BUSY: Errors.busy(2),
    QUOTA: Errors.quota(),
    EXTERNAL: Errors.external(),
    CLIENT_OUTDATED: Errors.clientOutdated(),
    SERVER: Errors.server(),
  };
  assert.deepEqual(Object.keys(made).sort(), [...Envelope.ERROR_CODES].sort());
  for (const [code, e] of Object.entries(made)) {
    assert.equal(e instanceof Errors.AppError, true, code);
    assert.equal(e instanceof Error, true, code);
    assert.equal(e.code, code);
    assert.equal(typeof e.message, 'string');
    assert.ok(e.message.length > 0);
  }
});

test('errors: the extra details belong to their own codes only', () => {
  assert.deepEqual(Errors.validation([{ path: 'a', code: 'TYPE', message: 'm' }]).details, {
    fields: [{ path: 'a', code: 'TYPE', message: 'm' }],
  });
  assert.deepEqual(Errors.blockedByRule('RULE-065').details, { rule_id: 'RULE-065' });
  assert.deepEqual(Errors.locked('RULE-010').details, { rule_id: 'RULE-010' });
  assert.deepEqual(Errors.busy(2).details, { retry_after: 2 });
  assert.deepEqual(Errors.authLocked(900).details, { retry_after: 900 });
  assert.deepEqual(
    Errors.conflict({ row_version: 3, updated_by_name: 'X', updated_at: 'T' }).details,
    { current: { row_version: 3, updated_by_name: 'X', updated_at: 'T' } },
  );
  assert.deepEqual(Errors.notFound().details, {});
  assert.deepEqual(Errors.forbidden().details, {});
  assert.deepEqual(
    Errors.make('NOT_FOUND', 'Unknown method.', { rule_id: 'RULE-001', retry_after: 5 }).details,
    {},
    'details of another code are dropped',
  );
});

test('errors: make refuses a code outside the list', () => {
  assert.throws(() => Errors.make('SOMETHING_ELSE', 'x'), /code/i);
  assert.throws(() => Errors.make(undefined, 'x'), /code/i);
});

test('errors: fromThrown keeps a real AppError as it is', () => {
  const e = Errors.blockedByRule('RULE-065');
  assert.equal(Errors.fromThrown(e), e);
});

test('errors: fromThrown turns any other error into SERVER with the generic message, even when it carries a .code', () => {
  const plain = new Error('Sheet "Employees" at 1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 failed');
  const withCode = Object.assign(new Error('Not a real calendar date.'), { code: 'INVALID_DATE' });
  const lookalike = Object.assign(new Error('x'), { code: 'FORBIDDEN' });
  const spoof = { isAppError: true, code: 'FORBIDDEN', message: 'x', details: {} };
  for (const thrown of [
    plain,
    withCode,
    lookalike,
    spoof,
    'a string',
    42,
    null,
    undefined,
    { code: 'NOT_FOUND' },
  ]) {
    const e = Errors.fromThrown(thrown);
    assert.equal(e instanceof Errors.AppError, true);
    assert.equal(e.code, 'SERVER', String(thrown && (thrown as Loose).code));
    assert.equal(e.message, 'Unexpected error.');
    assert.deepEqual(e.details, {});
  }
});

test('errors: an AppError from another realm or a copy is not trusted', () => {
  class Imposter extends Error {}
  const fake = Object.assign(new Imposter('Unauthorized'), { code: 'FORBIDDEN' });
  assert.equal(Errors.fromThrown(fake).code, 'SERVER');
});

test('errors: a server error keeps the original only out of the response (internal, not enumerable)', () => {
  const original = new Error('boom');
  const e = Errors.fromThrown(original);
  assert.equal(e.cause, original);
  assert.equal(Object.keys(e).includes('cause'), false);
  assert.doesNotMatch(JSON.stringify(e), /boom/);
});
