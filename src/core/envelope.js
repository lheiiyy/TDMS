'use strict';
// API envelope (API-CONTRACT §2): request validation and response builders. Pure logic, no Google service.
// The caller supplies request id, times and build in `ctx`; nothing here reads a clock.
const Envelope = (function () {
  const API_VERSION = 1;
  const ERROR_CODES = Object.freeze([
    'AUTH_FAILED', 'AUTH_LOCKED', 'AUTH_REQUIRED', 'SESSION_EXPIRED', 'FORBIDDEN', 'NOT_IN_SCOPE', 'NOT_FOUND', 'VALIDATION',
    'CONFLICT', 'LOCKED', 'BLOCKED_BY_RULE', 'CONFIG_MISSING', 'BUSY', 'QUOTA', 'EXTERNAL', 'CLIENT_OUTDATED', 'SERVER',
  ]);
  // The one list of `fields[].code` values (API-CONTRACT §2.2). validateRequest and Validate.run may emit only these.
  const FIELD_CODES = Object.freeze(['REQUIRED', 'TYPE', 'UNKNOWN_FIELD', 'FORMAT', 'VALUE', 'LENGTH', 'RANGE', 'ENUM']);
  // Fixed developer text per code. Used when a message looks unsafe (stack, URL, ID, several lines) and by the Errors factories.
  const DEFAULT_MESSAGES = Object.freeze({
    AUTH_FAILED: 'Sign-in failed.', AUTH_LOCKED: 'Sign-in is paused.', AUTH_REQUIRED: 'Sign-in is required.', SESSION_EXPIRED: 'The session has expired.',
    FORBIDDEN: 'Not permitted.', NOT_IN_SCOPE: 'Not available.', NOT_FOUND: 'Not found.', VALIDATION: 'Invalid request.', CONFLICT: 'The record was changed.',
    LOCKED: 'The record is locked.', BLOCKED_BY_RULE: 'A rule refuses this action.', CONFIG_MISSING: 'A required setting is not set.', BUSY: 'The system is busy.',
    QUOTA: 'A service limit was reached.', EXTERNAL: 'An external service failed.', CLIENT_OUTDATED: 'The client is out of date.', SERVER: 'Unexpected error.',
  });
  // Which extra detail belongs to which code (API-CONTRACT §2.2).
  const EXTRA_FOR = Object.freeze({ fields: ['VALIDATION'], rule_id: ['BLOCKED_BY_RULE', 'LOCKED'], retry_after: ['AUTH_LOCKED', 'BUSY'], current: ['CONFLICT'] });
  const RULE_ID_RE = /^RULE-\d{3,4}$/;
  const PAGE_KEYS = ['mode', 'page', 'page_size', 'total', 'has_more', 'next_cursor'];
  const CURRENT_KEYS = ['row_version', 'updated_by_name', 'updated_at'];
  const UNSAFE_MESSAGE = /\n|\r|\bat\s+[\w$.<>]+\s*\(|https?:\/\/|[a-z0-9-]+\.google(?:usercontent)?\.com|[A-Za-z0-9_-]{25,}/i;
  const KNOWN = ['v', 'build', 'rid', 'method', 'params', 'token', 'client_ref', 'reason'];
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const METHOD_RE = /^[a-z][a-zA-Z]*\.[a-z][a-zA-Z0-9]*$/;

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function bad(path, code, message) {
    return { path: path, code: code, message: message };
  }

  // Returns { ok: true, value } or { ok: false, fields: [{ path, code, message }] }.
  function validateRequest(req) {
    if (!isPlainObject(req)) return { ok: false, fields: [bad('$', 'TYPE', 'Request must be an object.')] };
    const fields = [];
    Object.keys(req).forEach(function (k) {
      if (KNOWN.indexOf(k) === -1) fields.push(bad(k, 'UNKNOWN_FIELD', 'Unknown field.'));
    });
    ['v', 'build', 'rid', 'method', 'params'].forEach(function (k) {
      if (req[k] === undefined) fields.push(bad(k, 'REQUIRED', 'Required.'));
    });
    if (req.v !== undefined && req.v !== API_VERSION) fields.push(bad('v', 'VALUE', 'Unsupported API version.'));
    if (req.build !== undefined && (typeof req.build !== 'string' || req.build === '')) fields.push(bad('build', 'TYPE', 'Must be non-empty text.'));
    if (req.rid !== undefined && !(typeof req.rid === 'string' && UUID_RE.test(req.rid))) fields.push(bad('rid', 'FORMAT', 'Must be a UUID.'));
    if (req.method !== undefined && !(typeof req.method === 'string' && METHOD_RE.test(req.method))) fields.push(bad('method', 'FORMAT', 'Must be module.action.'));
    if (req.params !== undefined && !isPlainObject(req.params)) fields.push(bad('params', 'TYPE', 'Must be an object.'));
    if (req.token !== undefined && typeof req.token !== 'string') fields.push(bad('token', 'TYPE', 'Must be text.'));
    if (req.reason !== undefined && typeof req.reason !== 'string') fields.push(bad('reason', 'TYPE', 'Must be text.'));
    if (req.client_ref !== undefined && !(typeof req.client_ref === 'string' && UUID_RE.test(req.client_ref))) fields.push(bad('client_ref', 'FORMAT', 'Must be a UUID.'));
    return fields.length ? { ok: false, fields: fields } : { ok: true, value: req };
  }

  // ctx: { rid, requestId, serverTime (ISO-8601 UTC), serverDate (yyyy-mm-dd), build }
  function meta(ctx) {
    return {
      request_id: ctx.requestId,
      rid: typeof ctx.rid === 'string' ? ctx.rid : null,
      server_time: ctx.serverTime,
      server_date: ctx.serverDate,
      api_version: API_VERSION,
      build: ctx.build,
    };
  }

  // extra: optional { page, as_of } for lists and summary-backed data. Only those keys reach the response.
  function success(data, ctx, extra) {
    const m = meta(ctx);
    if (extra && isPlainObject(extra.page)) {
      const page = {};
      PAGE_KEYS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(extra.page, k)) page[k] = extra.page[k];
      });
      m.page = page;
    }
    if (extra && typeof extra.as_of === 'string') m.as_of = extra.as_of;
    return { ok: true, data: data, meta: m };
  }

  // extra: optional { fields, rule_id, retry_after, current }; each is kept only for the code that owns it and only if well formed.
  // A message that looks like a stack trace, a Google URL or ID, or has several lines is replaced by the fixed text for the code (API-010).
  function failure(code, message, ctx, extra) {
    const c = ERROR_CODES.indexOf(code) === -1 ? 'SERVER' : code;
    const safe = typeof message === 'string' && message !== '' && !UNSAFE_MESSAGE.test(message);
    const error = { code: c, message: safe ? message : DEFAULT_MESSAGES[c] };
    const x = extra || {};
    if (EXTRA_FOR.fields.indexOf(c) !== -1 && Array.isArray(x.fields)) error.fields = x.fields;
    if (EXTRA_FOR.rule_id.indexOf(c) !== -1 && typeof x.rule_id === 'string' && RULE_ID_RE.test(x.rule_id)) error.rule_id = x.rule_id;
    if (EXTRA_FOR.retry_after.indexOf(c) !== -1 && typeof x.retry_after === 'number' && Number.isInteger(x.retry_after) && x.retry_after >= 0) error.retry_after = x.retry_after;
    if (EXTRA_FOR.current.indexOf(c) !== -1 && isPlainObject(x.current)) {
      const cur = {};
      CURRENT_KEYS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(x.current, k)) cur[k] = x.current[k];
      });
      error.current = cur;
    }
    return { ok: false, error: error, meta: meta(ctx) };
  }

  // Builds the failure for anything a service threw. Only a real AppError keeps its code (Errors.fromThrown); everything else is SERVER.
  function fromError(thrown, ctx) {
    const e = Errors.fromThrown(thrown);
    return failure(e.code, e.message, ctx, e.details);
  }

  return Object.freeze({ API_VERSION: API_VERSION, ERROR_CODES: ERROR_CODES, FIELD_CODES: FIELD_CODES, DEFAULT_MESSAGES: DEFAULT_MESSAGES, validateRequest: validateRequest, success: success, failure: failure, fromError: fromError });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Envelope;
