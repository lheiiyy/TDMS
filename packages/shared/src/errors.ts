// Error model (FS-06, port of archive/apps-script/src/core/errors.js; ARCHITECTURE §15, API-CONTRACT §4). Services throw an AppError; the controller turns it into a failure envelope.
// Only a real AppError is trusted. Any other thrown value, including a plain Error that carries a `.code` (for example the date kernel
// INVALID_DATE), becomes SERVER with the fixed generic message, so no internal text reaches the browser.
import { DEFAULT_MESSAGES, ERROR_CODES } from './envelope.js';

/** Which detail belongs to which code; anything else is dropped. */
const DETAILS_FOR: Readonly<Record<string, readonly string[]>> = Object.freeze({
  VALIDATION: ['fields'],
  BLOCKED_BY_RULE: ['rule_id'],
  LOCKED: ['rule_id'],
  AUTH_LOCKED: ['retry_after'],
  BUSY: ['retry_after'],
  CONFLICT: ['current'],
});

export class AppError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details || {};
  }
}

export function make(
  code: string,
  message?: string,
  details?: Record<string, unknown>,
  cause?: unknown,
): AppError {
  if (typeof code !== 'string' || !ERROR_CODES.includes(code))
    throw new Error('Unknown error code.');
  const allowed = DETAILS_FOR[code] || [];
  const kept: Record<string, unknown> = {};
  Object.keys(details || {}).forEach((k) => {
    if (allowed.includes(k)) kept[k] = (details as Record<string, unknown>)[k];
  });
  const e = new AppError(
    code,
    typeof message === 'string' && message !== '' ? message : DEFAULT_MESSAGES[code]!,
    kept,
  );
  if (cause !== undefined) Object.defineProperty(e, 'cause', { value: cause, enumerable: false });
  return e;
}

/** Anything that is not a real AppError becomes SERVER; the original is kept out of sight (not enumerable) for the error log. */
export function fromThrown(thrown: unknown): AppError {
  if (thrown instanceof AppError) return thrown;
  return make('SERVER', undefined, undefined, thrown);
}

export const authFailed = (m?: string): AppError => make('AUTH_FAILED', m);
export const authLocked = (retryAfter: number, m?: string): AppError =>
  make('AUTH_LOCKED', m, { retry_after: retryAfter });
export const authRequired = (m?: string): AppError => make('AUTH_REQUIRED', m);
export const sessionExpired = (m?: string): AppError => make('SESSION_EXPIRED', m);
export const forbidden = (m?: string): AppError => make('FORBIDDEN', m);
export const notInScope = (m?: string): AppError => make('NOT_IN_SCOPE', m);
export const notFound = (m?: string): AppError => make('NOT_FOUND', m);
export const validation = (fields: unknown, m?: string): AppError =>
  make('VALIDATION', m, { fields });
export const conflict = (current: unknown, m?: string): AppError =>
  make('CONFLICT', m, { current });
export const locked = (ruleId: string, m?: string): AppError =>
  make('LOCKED', m, { rule_id: ruleId });
export const blockedByRule = (ruleId: string, m?: string): AppError =>
  make('BLOCKED_BY_RULE', m, { rule_id: ruleId });
export const configMissing = (m?: string): AppError => make('CONFIG_MISSING', m);
export const busy = (retryAfter: number, m?: string): AppError =>
  make('BUSY', m, { retry_after: retryAfter });
export const quota = (m?: string): AppError => make('QUOTA', m);
export const external = (m?: string): AppError => make('EXTERNAL', m);
export const clientOutdated = (m?: string): AppError => make('CLIENT_OUTDATED', m);
export const server = (m?: string): AppError => make('SERVER', m);
