import { errors } from '@tdms/shared';

/** The body of `PUT /api/v1/settings/:key` (API-CONTRACT `settings.set`), checked before any query. */
export interface SettingWriteBody {
  value: string;
  effectiveFrom: string;
  supersedesId: string | null;
  reason: string | null;
}

const ALLOWED = new Set(['value', 'effective_from', 'supersedes_id', 'reason']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** PostgreSQL text cannot hold a NUL character, so it is refused here and not by the database. */
const NUL = '\u0000';
const SETTING_ID = /^SET-\d{6}$/;

/** Unknown fields (an actor, a key, a value type) are refused: only the four fields below are read. */
export function parseSettingWriteBody(body: unknown): SettingWriteBody {
  const problems: { path: string; code: string; message: string }[] = [];
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw errors.validation([{ path: 'body', code: 'FORMAT', message: 'Must be a JSON object.' }]);
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b))
    if (!ALLOWED.has(k))
      problems.push({ path: k, code: 'UNKNOWN_FIELD', message: 'This field is not accepted.' });
  if (
    typeof b.value !== 'string' ||
    b.value === '' ||
    b.value.length > 50000 ||
    b.value.includes(NUL)
  )
    problems.push({
      path: 'value',
      code: 'FORMAT',
      message: 'Must be text of 1 to 50000 characters, without a NUL character.',
    });
  if (
    typeof b.effective_from !== 'string' ||
    !DATE.test(b.effective_from) ||
    Number.isNaN(Date.parse(`${b.effective_from}T00:00:00Z`))
  )
    problems.push({
      path: 'effective_from',
      code: 'FORMAT',
      message: 'Must be a date as yyyy-mm-dd.',
    });
  if (
    b.supersedes_id !== undefined &&
    b.supersedes_id !== null &&
    (typeof b.supersedes_id !== 'string' || !SETTING_ID.test(b.supersedes_id))
  )
    problems.push({
      path: 'supersedes_id',
      code: 'FORMAT',
      message: 'Must be a setting version id such as SET-000001, or null.',
    });
  if (
    b.reason !== undefined &&
    b.reason !== null &&
    (typeof b.reason !== 'string' || b.reason.length > 500 || b.reason.includes(NUL))
  )
    problems.push({
      path: 'reason',
      code: 'FORMAT',
      message: 'Must be text of up to 500 characters, without a NUL character.',
    });
  if (problems.length > 0) throw errors.validation(problems);
  const reason = typeof b.reason === 'string' && b.reason.trim() !== '' ? b.reason.trim() : null;
  return {
    value: b.value as string,
    effectiveFrom: b.effective_from as string,
    supersedesId: (b.supersedes_id as string | null | undefined) ?? null,
    reason,
  };
}
