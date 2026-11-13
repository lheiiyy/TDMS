// API-CONTRACT §2: request validation and response shapes. Pure logic.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as EnvelopeNs from './envelope.js';
import * as ErrorsNs from './errors.js';

// The vectors deliberately pass wrong types to prove the kernel refuses them, so the module is used through a loose view.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = Record<string, any>;
const Envelope = EnvelopeNs as Loose;
const Errors = ErrorsNs as Loose;

const RID = '123e4567-e89b-42d3-a456-426614174000';
const good = () => ({ v: 1, build: 'b1', rid: RID, method: 'system.ping', params: {} });
const paths = (r: Loose) => r.fields.map((f: Loose) => f.path).sort();

test('envelope: a minimal valid request passes and is returned unchanged', () => {
  const r = Envelope.validateRequest(good());
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, good());
});

test('envelope: optional token, client_ref and reason are accepted', () => {
  const req = Object.assign(good(), { token: 't', client_ref: RID, reason: 'because' });
  assert.equal(Envelope.validateRequest(req).ok, true);
});

test('envelope: every required field is reported when missing', () => {
  for (const f of ['v', 'build', 'rid', 'method', 'params']) {
    const req: Loose = good();
    delete req[f];
    const r = Envelope.validateRequest(req);
    assert.equal(r.ok, false, f);
    assert.deepEqual(paths(r), [f]);
  }
});

test('envelope: wrong types and values are refused', () => {
  const bad: [string, unknown][] = [
    ['v', 2],
    ['v', '1'],
    ['build', ''],
    ['build', 5],
    ['rid', 'not-a-uuid'],
    ['rid', 7],
    ['method', 'ping'],
    ['method', 'System.ping'],
    ['method', 'system.'],
    ['method', 42],
    ['params', null],
    ['params', []],
    ['params', 'x'],
    ['token', 5],
    ['client_ref', 'nope'],
    ['reason', {}],
  ];
  for (const [f, value] of bad) {
    const r = Envelope.validateRequest(Object.assign(good(), { [f as string]: value }));
    assert.equal(r.ok, false, `${f}=${JSON.stringify(value)}`);
    assert.ok(paths(r).includes(f), f);
  }
});

test('envelope: unknown top-level fields are rejected', () => {
  const r = Envelope.validateRequest(Object.assign(good(), { extra: 1 }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.fields, [{ path: 'extra', code: 'UNKNOWN_FIELD', message: 'Unknown field.' }]);
});

test('envelope: a request that is not an object is refused', () => {
  for (const v of [null, undefined, 'x', 5, [], true]) {
    const r = Envelope.validateRequest(v);
    assert.equal(r.ok, false);
    assert.deepEqual(paths(r), ['$']);
  }
});

const ctx = {
  rid: RID,
  requestId: 'req-1',
  serverTime: '2026-10-10T00:00:00.000Z',
  serverDate: '2026-10-10',
  build: 'b1',
};

test('envelope: success carries ok, data and the §2.2 meta fields', () => {
  assert.deepEqual(Envelope.success({ a: 1 }, ctx), {
    ok: true,
    data: { a: 1 },
    meta: {
      request_id: 'req-1',
      rid: RID,
      server_time: ctx.serverTime,
      server_date: '2026-10-10',
      api_version: 1,
      build: 'b1',
    },
  });
});

test('envelope: failure carries the code, the message and the same meta; fields only when given', () => {
  const f = Envelope.failure('VALIDATION', 'Bad request.', ctx, {
    fields: [{ path: 'v', code: 'X', message: 'm' }],
  });
  assert.equal(f.ok, false);
  assert.equal(f.error.code, 'VALIDATION');
  assert.equal(f.error.message, 'Bad request.');
  assert.deepEqual(f.error.fields, [{ path: 'v', code: 'X', message: 'm' }]);
  assert.equal(f.meta.request_id, 'req-1');
  assert.equal('fields' in Envelope.failure('NOT_FOUND', 'Unknown method.', ctx), false);
});

test('envelope: an unknown error code becomes SERVER, and a missing rid is echoed as null', () => {
  const f = Envelope.failure('SOMETHING_ELSE', 'x', Object.assign({}, ctx, { rid: undefined }));
  assert.equal(f.error.code, 'SERVER');
  assert.equal(f.meta.rid, null);
});

test('envelope: the error code list is the API-CONTRACT §4 list', () => {
  assert.deepEqual([...Envelope.ERROR_CODES].sort(), [
    'AUTH_FAILED',
    'AUTH_LOCKED',
    'AUTH_REQUIRED',
    'BLOCKED_BY_RULE',
    'BUSY',
    'CLIENT_OUTDATED',
    'CONFIG_MISSING',
    'CONFLICT',
    'EXTERNAL',
    'FORBIDDEN',
    'LOCKED',
    'NOT_FOUND',
    'NOT_IN_SCOPE',
    'QUOTA',
    'SERVER',
    'SESSION_EXPIRED',
    'VALIDATION',
  ]);
});

test('envelope: responses hold no stack trace or Google URL', () => {
  const text = JSON.stringify([
    Envelope.success({}, ctx),
    Envelope.failure('SERVER', 'Unexpected error.', ctx),
  ]);
  assert.doesNotMatch(text, /stack|\bat \w+.*\(|google\.com/i);
});

// ---- Slice 1-002: failure details per code, list meta, fromError, last-line message guard (API-010) ----

test('envelope: failure carries rule_id, retry_after and current only for the codes that own them', () => {
  const cur = {
    row_version: 4,
    updated_by_name: 'Maria',
    updated_at: '2026-10-10T01:02:03.000Z',
    secret: 'x',
  };
  const c = Envelope.failure('CONFLICT', 'Changed.', ctx, {
    current: cur,
    rule_id: 'RULE-001',
    retry_after: 3,
  });
  assert.deepEqual(c.error.current, {
    row_version: 4,
    updated_by_name: 'Maria',
    updated_at: '2026-10-10T01:02:03.000Z',
  });
  assert.equal('rule_id' in c.error, false);
  assert.equal('retry_after' in c.error, false);
  assert.equal(
    Envelope.failure('BLOCKED_BY_RULE', 'Rule.', ctx, { rule_id: 'RULE-065' }).error.rule_id,
    'RULE-065',
  );
  assert.equal(
    Envelope.failure('LOCKED', 'Locked.', ctx, { rule_id: 'RULE-010' }).error.rule_id,
    'RULE-010',
  );
  assert.equal(Envelope.failure('BUSY', 'Busy.', ctx, { retry_after: 2 }).error.retry_after, 2);
  assert.equal(
    Envelope.failure('AUTH_LOCKED', 'Paused.', ctx, { retry_after: 900 }).error.retry_after,
    900,
  );
  assert.equal(
    'fields' in
      Envelope.failure('NOT_FOUND', 'x', ctx, { fields: [{ path: 'a', code: 'X', message: 'm' }] })
        .error,
    false,
    'fields belong to VALIDATION',
  );
});

test('envelope: a malformed rule_id, retry_after or current is dropped, never echoed', () => {
  assert.equal(
    'rule_id' in Envelope.failure('LOCKED', 'x', ctx, { rule_id: 'sheet Employees' }).error,
    false,
  );
  assert.equal('rule_id' in Envelope.failure('LOCKED', 'x', ctx, { rule_id: 5 }).error, false);
  assert.equal(
    'retry_after' in Envelope.failure('BUSY', 'x', ctx, { retry_after: -1 }).error,
    false,
  );
  assert.equal(
    'retry_after' in Envelope.failure('BUSY', 'x', ctx, { retry_after: 1.5 }).error,
    false,
  );
  assert.equal(
    'retry_after' in Envelope.failure('BUSY', 'x', ctx, { retry_after: '2' }).error,
    false,
  );
  assert.equal(
    'current' in Envelope.failure('CONFLICT', 'x', ctx, { current: 'row 5' }).error,
    false,
  );
});

test('envelope: success can carry meta.page and meta.as_of for lists and summary data, and nothing else', () => {
  const page = {
    mode: 'page',
    page: 1,
    page_size: 50,
    total: 120,
    has_more: true,
    next_cursor: null,
    extra: 'drop',
  };
  const s = Envelope.success([], ctx, { page: page, as_of: '2026-10-10T00:00:00.000Z', other: 1 });
  assert.deepEqual(s.meta.page, {
    mode: 'page',
    page: 1,
    page_size: 50,
    total: 120,
    has_more: true,
    next_cursor: null,
  });
  assert.equal(s.meta.as_of, '2026-10-10T00:00:00.000Z');
  assert.equal('other' in s.meta, false);
  const plain = Envelope.success([], ctx);
  assert.equal('page' in plain.meta, false);
  assert.equal('as_of' in plain.meta, false);
});

test('envelope: fromError builds the failure from an AppError, and from anything else a generic SERVER', () => {
  const f = Envelope.fromError(Errors.blockedByRule('RULE-065'), ctx);
  assert.equal(f.ok, false);
  assert.equal(f.error.code, 'BLOCKED_BY_RULE');
  assert.equal(f.error.rule_id, 'RULE-065');
  const v = Envelope.fromError(
    Errors.validation([{ path: 'a', code: 'REQUIRED', message: 'Required.' }]),
    ctx,
  );
  assert.deepEqual(v.error.fields, [{ path: 'a', code: 'REQUIRED', message: 'Required.' }]);
  const boom = Object.assign(
    new Error('Sheet "Employees" failed\n    at Repo.read (Repo.gs:10:5)'),
    { code: 'FORBIDDEN' },
  );
  const s = Envelope.fromError(boom, ctx);
  assert.equal(s.error.code, 'SERVER');
  assert.equal(s.error.message, 'Unexpected error.');
});

test('API-010: no response holds a stack trace, a Google URL, an ID, a sheet name or a credential', () => {
  // The look-alike IDs are built at run time so the repository ID scan (REPO-ID) never sees a literal.
  const fakeId = ['1AbCdEfGhIj', 'KlMnOpQrStUv', 'WxYz0123456789'].join('');
  const fakeScript = ['AKfycb', 'x'.repeat(40)].join('');
  const leaks = [
    'Error: boom\n    at Repo.read (Repo.gs:10:5)',
    'failed at https://docs.google.com/spreadsheets/' + 'd/' + fakeId + '/edit',
    'Drive file ' + fakeId + ' missing',
    'see https://script.google.com/macros/' + 's/' + fakeScript + '/exec',
    'line one\nline two',
  ];
  for (const text of leaks) {
    const f = Envelope.failure('SERVER', text, ctx);
    assert.equal(f.error.message, 'Unexpected error.', text);
    const g = Envelope.failure('NOT_FOUND', text, ctx);
    assert.equal(g.error.message, 'Not found.', text);
    assert.doesNotMatch(
      JSON.stringify([f, g]),
      /docs\.google|script\.google|1AbCdEf|\n|\bat \w+\.\w+ \(/i,
    );
  }
  assert.equal(
    Envelope.failure('NOT_FOUND', 'Unknown method.', ctx).error.message,
    'Unknown method.',
    'a clean developer message is kept',
  );
});
