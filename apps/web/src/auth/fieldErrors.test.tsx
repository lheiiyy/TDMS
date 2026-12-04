import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from './client';
import {
  CHANGE_FIELDS,
  CONFIRM_EMPTY,
  CONFIRM_MISMATCH,
  CURRENT_EMPTY,
  ID_EMPTY,
  ID_NOT_DIGITS,
  PASSWORD_EMPTY,
  SIGN_IN_FIELDS,
  changeChecks,
  digitsOnly,
  fieldErrorsFromApi,
  firstInvalid,
  signInChecks,
} from './fieldErrors';
import { PasswordField, TextField } from './fields';
import { messageForError } from './errors';
import { unmetPasswordRules } from './passwordHint';
import { FORGOT_PASSWORD_HELP, SignInPage } from './SignInPage';

const noop = () => Promise.resolve(undefined);
const apiError = (code: string, fields: ApiError['fields'] = []): ApiError => ({
  code,
  status: 400,
  fields,
});

describe('Employee ID input (FS-15-EXACT2)', () => {
  it('removes every non-digit, including a pasted EMP- prefix, and never pads', () => {
    expect(digitsOnly('EMP-000108')).toBe('000108');
    expect(digitsOnly('emp 12a3-4')).toBe('1234');
    expect(digitsOnly('7')).toBe('7');
    expect(digitsOnly('')).toBe('');
  });

  const html = renderToString(<SignInPage onSignIn={noop} />);
  it('draws a fixed, non-editable EMP- prefix inside the field box, outside the input', () => {
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>EMP-<\/span><input id="employee-id"/);
    expect(html).not.toMatch(/<input[^>]*value="EMP-/);
  });
  it('has the placeholder 000000 and the numeric keyboard attributes', () => {
    const input = html.match(/<input[^>]*id="employee-id"[^>]*>/)?.[0] ?? '';
    expect(input).toContain('placeholder="000000"');
    expect(input).toContain('inputMode="numeric"');
    expect(input).toContain('pattern="[0-9]*"');
    expect(html).not.toContain('EMP-000108');
  });
  it('turns off native validation bubbles so the field messages show', () => {
    expect(html).toMatch(/<form[^>]*noValidate/);
  });
});

describe('forgot-password help line (FS-15-EXACT2)', () => {
  const html = renderToString(<SignInPage onSignIn={noop} />);
  it('is the exact text, plain, with no link to a reset page', () => {
    expect(FORGOT_PASSWORD_HELP).toBe(
      'Forgot your password? Ask your System Admin for a new temporary password.',
    );
    expect(html).toContain(`>${FORGOT_PASSWORD_HELP}</p>`);
    expect(html).not.toContain('Forgot password?');
    expect((html.match(/<a /g) ?? []).length).toBe(0);
  });
});

describe('sign-in client checks', () => {
  it('flags an empty ID and an empty entry, each in plain English', () => {
    expect(signInChecks('', '')).toEqual({ 'employee-id': [ID_EMPTY], password: [PASSWORD_EMPTY] });
    expect(ID_EMPTY).toBe('Enter your Employee ID.');
    expect(PASSWORD_EMPTY).toBe('Enter your password.');
  });
  it('flags an ID that is not digits only', () => {
    expect(signInChecks('EMP-1', 'x')).toEqual({ 'employee-id': [ID_NOT_DIGITS] });
    expect(ID_NOT_DIGITS).toBe('The Employee ID must contain digits only.');
  });
  it('passes digits and checks format only (never whether the ID exists)', () => {
    expect(signInChecks('000108', 'p')).toEqual({});
    expect(signInChecks('1', 'p')).toEqual({});
    for (const text of [ID_EMPTY, ID_NOT_DIGITS, PASSWORD_EMPTY]) {
      expect(text).not.toMatch(/exist|found|unknown|registered|wrong|incorrect/i);
    }
  });
  it('focuses the first invalid field in screen order', () => {
    expect(firstInvalid(signInChecks('', ''), SIGN_IN_FIELDS)).toBe('employee-id');
    expect(firstInvalid(signInChecks('1', ''), SIGN_IN_FIELDS)).toBe('password');
    expect(firstInvalid({}, SIGN_IN_FIELDS)).toBeUndefined();
  });
});

describe('change-password client checks', () => {
  it('flags an empty current entry and an empty confirmation', () => {
    const out = changeChecks('', 'Good-pass-1', '');
    expect(out['current-password']).toEqual([CURRENT_EMPTY]);
    expect(out['confirm-password']).toEqual([CONFIRM_EMPTY]);
    expect(out['new-password']).toBeUndefined();
  });
  it('flags new passwords that are not equal', () => {
    expect(changeChecks('Old-pass-1', 'Good-pass-1', 'Good-pass-2')['confirm-password']).toEqual([
      CONFIRM_MISMATCH,
    ]);
  });
  it('lists every unmet rule at once, not only the first', () => {
    expect(unmetPasswordRules('', '')).toEqual([
      'The new password must have at least 8 characters.',
      'The new password must contain a letter.',
      'The new password must contain a number.',
    ]);
    expect(unmetPasswordRules('abc', 'x')).toEqual([
      'The new password must have at least 8 characters.',
      'The new password must contain a number.',
    ]);
    expect(unmetPasswordRules('Same-pass-1', 'Same-pass-1')).toEqual([
      'The new password must be different from the current password.',
    ]);
    expect(unmetPasswordRules('x'.repeat(129), '')).toContain(
      'The new password must have at most 128 characters.',
    );
    expect(changeChecks('Old', 'abc', 'abc')['new-password']).toHaveLength(2);
    expect(changeChecks('Old-pass-1', 'Good-pass-1', 'Good-pass-1')).toEqual({});
  });
  it('focuses the first invalid field in screen order', () => {
    expect(firstInvalid(changeChecks('', 'a', 'b'), CHANGE_FIELDS)).toBe('current-password');
    expect(firstInvalid(changeChecks('o', 'a', 'b'), CHANGE_FIELDS)).toBe('new-password');
    expect(firstInvalid(changeChecks('o', 'Good-pass-1', 'b'), CHANGE_FIELDS)).toBe(
      'confirm-password',
    );
  });
});

describe('API VALIDATION fields to per-field messages', () => {
  it('maps sign-in paths to the input ids', () => {
    const error = apiError('VALIDATION', [
      { path: 'hr_employee_no', code: 'REQUIRED', message: 'server text' },
      { path: 'password', code: 'TYPE', message: 'server text' },
    ]);
    expect(fieldErrorsFromApi(error, 'sign-in')).toEqual({
      'employee-id': [ID_EMPTY],
      password: ['This entry is not valid.'],
    });
  });
  it('maps change-password paths and codes, and shows no server text', () => {
    const error = apiError('VALIDATION', [
      { path: 'new_password', code: 'TOO_SHORT', message: 'server text' },
      { path: 'new_password', code: 'NEEDS_DIGIT', message: 'server text' },
      { path: 'current_password', code: 'REQUIRED', message: 'server text' },
    ]);
    const out = fieldErrorsFromApi(error, 'change');
    expect(out['new-password']).toEqual([
      'The new password must have at least 8 characters.',
      'The new password must contain a number.',
    ]);
    expect(out['current-password']).toEqual([CURRENT_EMPTY]);
    expect(JSON.stringify(out)).not.toContain('server text');
  });
  it('leaves unknown paths and other codes to the banner', () => {
    expect(
      fieldErrorsFromApi(
        apiError('VALIDATION', [{ path: 'unknown', code: 'UNKNOWN_FIELD', message: 'x' }]),
        'sign-in',
      ),
    ).toEqual({});
    expect(fieldErrorsFromApi(apiError('AUTH_FAILED'), 'sign-in')).toEqual({});
  });
});

describe('banner wording stays generic (FS-15-EXACT2)', () => {
  it('AUTH_FAILED never says which of the ID or the password was wrong', () => {
    const text = messageForError({ code: 'AUTH_FAILED', status: 401 });
    expect(text).toBe('The Employee ID or password is not correct.');
    expect(text).not.toMatch(
      /(?:ID|Employee ID) is (?:wrong|not|unknown)|password is (?:wrong|incorrect)|unknown|exist/i,
    );
    expect(text).toContain('Employee ID or password');
  });
  it('AUTH_LOCKED, SESSION_EXPIRED and network errors keep their banner text', () => {
    expect(messageForError({ code: 'AUTH_LOCKED', status: 429, retryAfter: 120 })).toBe(
      'Too many attempts. Try again in 2 minutes.',
    );
    expect(messageForError({ code: 'SESSION_EXPIRED', status: 401 })).toBe(
      'Your session has ended. Sign in again.',
    );
    expect(messageForError({ code: 'NETWORK', status: 0 })).toBe(
      'The server could not be reached.',
    );
  });
});

describe('field markup', () => {
  it('shows no error attributes when valid', () => {
    const html = renderToString(<TextField id="f" label="Field" />);
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('aria-describedby');
    expect(html).toContain('border-input-line');
    expect(html).not.toContain('border-danger');
  });
  it('marks an invalid text field with a red border, aria-invalid, aria-describedby and the message', () => {
    const html = renderToString(<TextField id="f" label="Field" errors={['Enter it.']} />);
    expect(html).toContain('border-danger');
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/);
    expect(html).toMatch(/<input[^>]*aria-describedby="f-error"/);
    expect(html).toMatch(/<div id="f-error"[^>]*><p>Enter it\.<\/p><\/div>/);
  });
  it('keeps the form-level id in aria-describedby after the field message', () => {
    const html = renderToString(
      <PasswordField
        id="p"
        label="Password"
        autoComplete="current-password"
        value=""
        onChange={() => undefined}
        describedBy="status"
        errors={['A.', 'B.']}
      />,
    );
    expect(html).toMatch(/<input[^>]*aria-describedby="p-error status"/);
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/);
    expect(html).toContain('<p>A.</p><p>B.</p>');
  });
});
