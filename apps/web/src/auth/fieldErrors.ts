// FS-15-EXACT2: per-field messages for the sign-in and change-password screens. Pure; no I/O. The
// client checks only the format of what was typed and never ask whether an Employee ID exists, so
// no message tells an ID that exists from one that does not. Text is plain formal English and is
// built from the field and the code, never from the server's own message.
import type { ApiError } from './client';
import { unmetPasswordRules } from './passwordHint';

/** The input ids of the two screens, in screen order (the first invalid one gets the focus). */
export const SIGN_IN_FIELDS = ['employee-id', 'password'] as const;
export const CHANGE_FIELDS = ['current-password', 'new-password', 'confirm-password'] as const;

/** Messages by input id. A field with no entry is valid. */
export type FieldErrors = Partial<Record<string, string[]>>;

export const ID_EMPTY = 'Enter your Employee ID.';
export const ID_NOT_DIGITS = 'The Employee ID must contain digits only.';
export const PASSWORD_EMPTY = 'Enter your password.';
export const CURRENT_EMPTY = 'Enter your current password.';
export const CONFIRM_EMPTY = 'Confirm your new password.';
export const CONFIRM_MISMATCH = 'The new password and the confirmation do not match.';

/** The Employee ID field takes digits only: every other character (a pasted `EMP-`) is removed. */
export function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

/** First field of `order` that has a message; undefined when all are valid. */
export function firstInvalid(errors: FieldErrors, order: readonly string[]): string | undefined {
  return order.find((id) => (errors[id]?.length ?? 0) > 0);
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.values(errors).some((list) => (list?.length ?? 0) > 0);
}

/** Checks before sign-in is sent. Format only. */
export function signInChecks(employeeNo: string, password: string): FieldErrors {
  const out: FieldErrors = {};
  const id = employeeNo.trim();
  if (id === '') out['employee-id'] = [ID_EMPTY];
  else if (!/^[0-9]+$/.test(id)) out['employee-id'] = [ID_NOT_DIGITS];
  if (password === '') out.password = [PASSWORD_EMPTY];
  return out;
}

/** Checks before a password change is sent; every unmet password rule is listed. */
export function changeChecks(current: string, next: string, confirm: string): FieldErrors {
  const out: FieldErrors = {};
  if (current === '') out['current-password'] = [CURRENT_EMPTY];
  const rules = unmetPasswordRules(next, current);
  if (rules.length > 0) out['new-password'] = rules;
  if (confirm === '') out['confirm-password'] = [CONFIRM_EMPTY];
  else if (next !== confirm) out['confirm-password'] = [CONFIRM_MISMATCH];
  return out;
}

const SIGN_IN_PATHS: Record<string, { id: string; empty: string }> = {
  hr_employee_no: { id: 'employee-id', empty: ID_EMPTY },
  password: { id: 'password', empty: PASSWORD_EMPTY },
};
const CHANGE_PATHS: Record<string, { id: string; empty: string }> = {
  current_password: { id: 'current-password', empty: CURRENT_EMPTY },
  new_password: { id: 'new-password', empty: 'Enter a new password.' },
};

const NEW_PASSWORD_CODES: Record<string, string> = {
  TOO_SHORT: 'The new password must have at least 8 characters.',
  TOO_LONG: 'The new password must have at most 128 characters.',
  NEEDS_LETTER: 'The new password must contain a letter.',
  NEEDS_DIGIT: 'The new password must contain a number.',
  SAME_AS_CURRENT: 'The new password must be different from the current password.',
};

/**
 * Maps the `fields` of an API VALIDATION error to messages under the named inputs. A path that is
 * not one of the screen's fields is left out, so the form banner still carries the error.
 */
export function fieldErrorsFromApi(error: ApiError, screen: 'sign-in' | 'change'): FieldErrors {
  if (error.code !== 'VALIDATION') return {};
  const paths = screen === 'sign-in' ? SIGN_IN_PATHS : CHANGE_PATHS;
  const out: FieldErrors = {};
  for (const problem of error.fields ?? []) {
    const target = paths[problem.path];
    if (!target) continue;
    const text =
      problem.code === 'REQUIRED'
        ? target.empty
        : ((screen === 'change' && target.id === 'new-password'
            ? NEW_PASSWORD_CODES[problem.code]
            : undefined) ??
          (target.id === 'employee-id' ? ID_NOT_DIGITS : 'This entry is not valid.'));
    const list = out[target.id] ?? [];
    if (!list.includes(text)) list.push(text);
    out[target.id] = list;
  }
  return out;
}
