'use strict';
// Error model (ARCHITECTURE §15, API-CONTRACT §4). Services throw an AppError; the dispatcher turns it into a failure envelope.
// Only a real AppError is trusted. Any other thrown value, including a plain Error that carries a `.code` (for example DateRules
// INVALID_DATE), becomes SERVER with the fixed generic message, so no internal text reaches the browser.
// Envelope is read at call time only (load order does not matter, ARC-10).
const Errors = (function () {
  // Which detail belongs to which code; anything else is dropped.
  const DETAILS_FOR = Object.freeze({
    VALIDATION: ['fields'], BLOCKED_BY_RULE: ['rule_id'], LOCKED: ['rule_id'], AUTH_LOCKED: ['retry_after'], BUSY: ['retry_after'], CONFLICT: ['current'],
  });

  class AppError extends Error {
    constructor(code, message, details) {
      super(message);
      this.name = 'AppError';
      this.code = code;
      this.details = details || {};
    }
  }

  function make(code, message, details, cause) {
    if (typeof code !== 'string' || Envelope.ERROR_CODES.indexOf(code) === -1) throw new Error('Unknown error code.');
    const allowed = DETAILS_FOR[code] || [];
    const kept = {};
    Object.keys(details || {}).forEach(function (k) {
      if (allowed.indexOf(k) !== -1) kept[k] = details[k];
    });
    const e = new AppError(code, typeof message === 'string' && message !== '' ? message : Envelope.DEFAULT_MESSAGES[code], kept);
    if (cause !== undefined) Object.defineProperty(e, 'cause', { value: cause, enumerable: false });
    return e;
  }

  // Anything that is not a real AppError becomes SERVER; the original is kept out of sight (not enumerable) for error_log.
  function fromThrown(thrown) {
    if (thrown instanceof AppError) return thrown;
    return make('SERVER', undefined, undefined, thrown);
  }

  return Object.freeze({
    AppError: AppError,
    make: make,
    fromThrown: fromThrown,
    authFailed: function (m) { return make('AUTH_FAILED', m); },
    authLocked: function (retryAfter, m) { return make('AUTH_LOCKED', m, { retry_after: retryAfter }); },
    authRequired: function (m) { return make('AUTH_REQUIRED', m); },
    sessionExpired: function (m) { return make('SESSION_EXPIRED', m); },
    forbidden: function (m) { return make('FORBIDDEN', m); },
    notInScope: function (m) { return make('NOT_IN_SCOPE', m); },
    notFound: function (m) { return make('NOT_FOUND', m); },
    validation: function (fields, m) { return make('VALIDATION', m, { fields: fields }); },
    conflict: function (current, m) { return make('CONFLICT', m, { current: current }); },
    locked: function (ruleId, m) { return make('LOCKED', m, { rule_id: ruleId }); },
    blockedByRule: function (ruleId, m) { return make('BLOCKED_BY_RULE', m, { rule_id: ruleId }); },
    configMissing: function (m) { return make('CONFIG_MISSING', m); },
    busy: function (retryAfter, m) { return make('BUSY', m, { retry_after: retryAfter }); },
    quota: function (m) { return make('QUOTA', m); },
    external: function (m) { return make('EXTERNAL', m); },
    clientOutdated: function (m) { return make('CLIENT_OUTDATED', m); },
    server: function (m) { return make('SERVER', m); },
  });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Errors;
