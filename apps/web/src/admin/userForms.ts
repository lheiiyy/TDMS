// FS-21: the checks and fixed texts of the Users write forms. Pure: no I/O. The API stays the authority
// (it checks the same rules again); these checks only save a round trip. A message never echoes the value.
import type { ApiError } from '../auth/client';

/** The five T&D roles an Admin may give (PERMISSIONS; Store Head and Area Manager are v2). */
export const ROLE_CHOICES: readonly { value: string; label: string }[] = [
  { value: 'officer', label: 'Officer' },
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'manager', label: 'Manager' },
  { value: 'senior', label: 'Senior' },
  { value: 'admin', label: 'Admin' },
];

export const REASON_MIN = 5;
export const REASON_MAX = 500;
const CONTROL = /[\u0000-\u001f\u007f]/;

export type FormProblems = Readonly<Record<string, string>>;

export interface CreateValues {
  readonly hr_employee_no: string;
  readonly short_name: string;
  readonly role_code: string;
  readonly reason: string;
}

/** The reason of a role change, deactivation or reactivation: required, 5 to 500 characters. */
export function reasonProblem(reason: string, optional = false): string | undefined {
  const text = reason.trim();
  if (text === '') return optional ? undefined : 'Enter the reason.';
  if (text.length < REASON_MIN) return `Use at least ${REASON_MIN} characters.`;
  if (text.length > REASON_MAX) return `Use at most ${REASON_MAX} characters.`;
  if (CONTROL.test(text)) return 'Remove the special characters.';
  return undefined;
}

/** Problems of the create form by field name; an empty object means the form may be sent. */
export function checkCreate(values: CreateValues): FormProblems {
  const out: Record<string, string> = {};
  const no = values.hr_employee_no.trim();
  if (no === '') out.hr_employee_no = 'Enter the employee ID.';
  else if (!/^[0-9]{1,32}$/.test(no)) out.hr_employee_no = 'Use digits only.';
  const name = values.short_name.trim();
  if (name === '') out.short_name = 'Enter the name.';
  else if (name.length > 60) out.short_name = 'Use at most 60 characters.';
  else if (CONTROL.test(name)) out.short_name = 'Remove the special characters.';
  if (!ROLE_CHOICES.some((r) => r.value === values.role_code)) out.role_code = 'Choose a role.';
  const reason = reasonProblem(values.reason, true);
  if (reason !== undefined) out.reason = reason;
  return out;
}

/** The body of the create call; the reason is left out when empty. */
export function createBody(values: CreateValues): Record<string, string> {
  const reason = values.reason.trim();
  return {
    hr_employee_no: values.hr_employee_no.trim(),
    short_name: values.short_name.trim(),
    role_code: values.role_code,
    ...(reason === '' ? {} : { reason }),
  };
}

const FIELD_NAMES = ['hr_employee_no', 'short_name', 'role_code', 'reason'] as const;

/** Field messages of a VALIDATION error, from the code only (never the server's own text). */
export function serverProblems(error: ApiError): FormProblems {
  const out: Record<string, string> = {};
  for (const f of error.fields ?? []) {
    if (!(FIELD_NAMES as readonly string[]).includes(f.path)) continue;
    out[f.path] =
      f.code === 'DUPLICATE'
        ? 'This value is already in use by an active user.'
        : 'Check this entry.';
  }
  return out;
}

export const CONFLICT_TEXT =
  'This user was changed by someone else. Reload to see the latest version, then try again.';

/** The text of a failed write, from the code only. A rule block names the rule in plain words. */
export function userWriteFailureText(error: ApiError): string {
  switch (error.code) {
    case 'CONFLICT':
      return CONFLICT_TEXT;
    case 'FORBIDDEN':
      return 'You are not allowed to do this. Ask a System Admin if you think you should be.';
    case 'NOT_FOUND':
      return 'This user no longer exists. Reload the list.';
    case 'BLOCKED_BY_RULE':
      return 'This change is not allowed: the last active System Admin or the last Executive Committee officer cannot be changed, and you cannot change or deactivate yourself.';
    case 'VALIDATION':
      return 'Check the highlighted entries and try again.';
    case 'NETWORK':
    case 'TIMEOUT':
    case 'BAD_RESPONSE':
      return 'The server could not be reached. Try again in a moment.';
    default:
      return 'Something went wrong. Try again.';
  }
}
