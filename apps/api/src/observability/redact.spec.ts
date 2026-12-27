import { REDACTED, redact } from './redact.js';

describe('redact (by key name, case-insensitive, any depth)', () => {
  const sensitive = [
    'password',
    'passwd',
    'password_hash',
    'token_hash',
    'current_password',
    'new_password',
    'token',
    'accessToken',
    'secret',
    'clientSecret',
    'cookie',
    'Set-Cookie',
    'authorization',
    'Authorization',
    'apiKey',
    'api_key',
    'employeeNo',
    'empNo',
    'hrEmployeeNo',
    'employee-no',
    'sessionId',
    'firstName',
    'last_name',
    'fullName',
    'mobile',
    'phone',
    'birthDate',
    'birth_date',
    'dob',
    'employee_no',
    'emp_no',
    'email',
    'homeAddress',
    'suffix',
    'middle_name',
    'legacy_ref',
    'aliasValue',
    'agency_name',
    'agencyName',
    'hr_employee_no',
    // FS-37: the TDD team importer's fields and its one-time passwords
    'temporary_password',
    'temporaryPassword',
    'temporary_passwords',
    'short_name',
    'shortName',
    // FS-38: the HR masterlist importer's person columns
    'first_name',
    'last_name',
  ];

  it.each(sensitive)('redacts the value under the key %s', (key) => {
    expect(redact({ [key]: 'seeded-value', keep: 1 })).toEqual({ [key]: REDACTED, keep: 1 });
  });

  it('redacts nested objects and arrays', () => {
    const out = redact({
      a: { b: [{ password: 'x', ok: 'y' }, { deep: { token: 't' } }] },
    });
    expect(out).toEqual({
      a: { b: [{ password: REDACTED, ok: 'y' }, { deep: { token: REDACTED } }] },
    });
  });

  it('keeps non-sensitive keys and primitive values', () => {
    expect(redact({ method: 'GET', status: 200, ok: true, none: null })).toEqual({
      method: 'GET',
      status: 200,
      ok: true,
      none: null,
    });
  });

  it('does not mutate its input and survives a cycle', () => {
    const input: Record<string, unknown> = { password: 'x' };
    input.self = input;
    const out = redact(input) as Record<string, unknown>;
    expect(input.password).toBe('x');
    expect(out.password).toBe(REDACTED);
  });
});
