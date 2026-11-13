// Error codes, field codes and fixed messages (FS-06, API-CONTRACT §2.2 and §4). A separate module so errors and envelope do not import each other.

export const ERROR_CODES: readonly string[] = Object.freeze([
  'AUTH_FAILED',
  'AUTH_LOCKED',
  'AUTH_REQUIRED',
  'SESSION_EXPIRED',
  'FORBIDDEN',
  'NOT_IN_SCOPE',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'LOCKED',
  'BLOCKED_BY_RULE',
  'CONFIG_MISSING',
  'BUSY',
  'QUOTA',
  'EXTERNAL',
  'CLIENT_OUTDATED',
  'SERVER',
]);
// The one list of `fields[].code` values (API-CONTRACT §2.2). validateRequest and validate.run may emit only these.
export const FIELD_CODES: readonly string[] = Object.freeze([
  'REQUIRED',
  'TYPE',
  'UNKNOWN_FIELD',
  'FORMAT',
  'VALUE',
  'LENGTH',
  'RANGE',
  'ENUM',
]);
// Fixed developer text per code. Used when a message looks unsafe (stack, URL, ID, several lines) and by the error factories.
export const DEFAULT_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  AUTH_FAILED: 'Sign-in failed.',
  AUTH_LOCKED: 'Sign-in is paused.',
  AUTH_REQUIRED: 'Sign-in is required.',
  SESSION_EXPIRED: 'The session has expired.',
  FORBIDDEN: 'Not permitted.',
  NOT_IN_SCOPE: 'Not available.',
  NOT_FOUND: 'Not found.',
  VALIDATION: 'Invalid request.',
  CONFLICT: 'The record was changed.',
  LOCKED: 'The record is locked.',
  BLOCKED_BY_RULE: 'A rule refuses this action.',
  CONFIG_MISSING: 'A required setting is not set.',
  BUSY: 'The system is busy.',
  QUOTA: 'A service limit was reached.',
  EXTERNAL: 'An external service failed.',
  CLIENT_OUTDATED: 'The client is out of date.',
  SERVER: 'Unexpected error.',
});
