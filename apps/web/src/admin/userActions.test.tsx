import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from '../auth/client';
import { CreateUserForm, RoleForm, StatusForm, TemporaryPasswordPanel } from './UserActions';
import { UserDetail } from './UsersScreen';
import {
  checkCreate,
  createBody,
  reasonProblem,
  serverProblems,
  userWriteFailureText,
} from './userForms';

// FS-21: the Users write forms. Synthetic data only.
const noop = () => undefined;
const USER = {
  id: 'USR-0101',
  hr_employee_no: '990001',
  short_name: 'Synthetic Ana',
  role_code: 'officer',
  status: 'active',
  execom_officer: false,
  must_change_password: true,
  last_login_at: null,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-01-02T00:00:00.000000Z',
  row_version: 2,
};
const GOOD = {
  hr_employee_no: '990001',
  short_name: 'Synthetic Ana',
  role_code: 'officer',
  reason: '',
};

describe('form checks (PERM-110)', () => {
  it('passes a good create form and builds the body without an empty reason', () => {
    expect(checkCreate(GOOD)).toEqual({});
    expect(createBody({ ...GOOD, short_name: ' Synthetic Ana ' })).toEqual({
      hr_employee_no: '990001',
      short_name: 'Synthetic Ana',
      role_code: 'officer',
    });
    expect(createBody({ ...GOOD, reason: ' New hire. ' }).reason).toBe('New hire.');
  });
  it('flags each bad entry with a fixed message that never echoes the value', () => {
    const p = checkCreate({
      hr_employee_no: 'ab\u0000',
      short_name: '',
      role_code: 'store_head',
      reason: 'no',
    });
    expect(Object.keys(p).sort()).toEqual(['hr_employee_no', 'reason', 'role_code', 'short_name']);
    expect(JSON.stringify(p)).not.toContain('store_head');
  });
  it('needs a reason of 5 to 500 characters for a role change or status change', () => {
    expect(reasonProblem('')).toBe('Enter the reason.');
    expect(reasonProblem('four')).toBeDefined();
    expect(reasonProblem('x'.repeat(501))).toBeDefined();
    expect(reasonProblem('Approved by the head.')).toBeUndefined();
    expect(reasonProblem('', true)).toBeUndefined();
  });
  it('maps a DUPLICATE field and fixed failure texts from the code only', () => {
    const e = {
      code: 'VALIDATION',
      status: 400,
      fields: [{ path: 'short_name', code: 'DUPLICATE', message: 'server text' }],
    } as ApiError;
    expect(serverProblems(e).short_name).toContain('already in use');
    expect(userWriteFailureText({ code: 'CONFLICT', status: 409 })).toContain('Reload');
    expect(userWriteFailureText({ code: 'BLOCKED_BY_RULE', status: 409 })).toContain('last active');
    expect(userWriteFailureText({ code: 'X', status: 500 })).toBe(
      'Something went wrong. Try again.',
    );
  });
});

describe('Users panels', () => {
  it('the create form has the four fields, only the five T&D roles, and no password field', () => {
    const out = renderToString(
      <CreateUserForm
        values={GOOD}
        problems={{}}
        busy={false}
        onChange={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    for (const id of [
      'field-hr_employee_no',
      'field-short_name',
      'field-role_code',
      'field-reason',
    ])
      expect(out).toContain(id);
    expect(out).not.toContain('store_head');
    expect(out).not.toContain('type="password"');
  });
  it('the role form leaves out the current role and shows a conflict with a Reload button', () => {
    const out = renderToString(
      <RoleForm
        name="Synthetic Ana"
        currentRole="officer"
        role=""
        reason=""
        problems={{}}
        failure={{ code: 'CONFLICT', status: 409 }}
        busy={false}
        onRole={noop}
        onReason={noop}
        onSubmit={noop}
        onCancel={noop}
        onReload={noop}
      />,
    );
    expect(out).not.toContain('value="officer"');
    expect(out).toContain('value="supervisor"');
    expect(out).toContain('Reload');
  });
  it('the status form names the effect of a deactivation and of a reactivation', () => {
    const base = {
      name: 'Synthetic Ana',
      reason: '',
      problems: {},
      busy: false,
      onReason: noop,
      onSubmit: noop,
      onCancel: noop,
      onReload: noop,
    };
    expect(renderToString(<StatusForm {...base} deactivate />)).toContain(
      'signed out of every open session',
    );
    expect(renderToString(<StatusForm {...base} deactivate={false} />)).toContain('Reactivate');
  });
  it('the password panel shows the password once with a Copy button and says it is shown once', () => {
    const out = renderToString(
      <TemporaryPasswordPanel name="Synthetic Ana" password="Synthetic-Temp-9x" onDone={noop} />,
    );
    expect(out).toContain('Synthetic-Temp-9x');
    expect(out).toContain('shown once');
    expect(out).toContain('Copy');
  });
  it('the detail shows only the action buttons it is given', () => {
    const none = renderToString(<UserDetail user={USER} onClose={noop} />);
    expect(none).not.toContain('Deactivate');
    expect(none).not.toContain('Change role');
    const some = renderToString(
      <UserDetail user={USER} onClose={noop} actions={{ onRole: noop, onDeactivate: noop }} />,
    );
    expect(some).toContain('Change role');
    expect(some).toContain('Deactivate');
    expect(some).not.toContain('Reactivate');
  });
});
