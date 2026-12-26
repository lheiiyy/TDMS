export const REDACTED = '[REDACTED]';

/**
 * Deny-list by key name (case-insensitive substring). Over-redaction is the safe side: a key such
 * as "hostname" is hidden too, so log the error class under "errorClass", not "errorName".
 */
const SENSITIVE_KEY_PARTS = [
  'password',
  'hash',
  'passwd',
  'token',
  'secret',
  'cookie',
  'authorization',
  'apikey',
  'session',
  'name',
  'mobile',
  'phone',
  'birth',
  'dob',
  'employeeno',
  'empno',
  'email',
  'address',
  'alias',
  'suffix',
  'legacyref',
  'agency',
];

const MAX_DEPTH = 8;

function isSensitiveKey(key: string): boolean {
  // Strip "_" and "-" so employee_no, employee-no and employeeNo all match the same part.
  const lower = key.toLowerCase().replace(/[_-]/g, '');
  return SENSITIVE_KEY_PARTS.some((part) => lower.includes(part));
}

/** Returns a copy of the value with every sensitive key's value replaced. Never mutates. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return REDACTED;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = isSensitiveKey(key) ? REDACTED : redact(item, depth + 1);
  }
  return out;
}
