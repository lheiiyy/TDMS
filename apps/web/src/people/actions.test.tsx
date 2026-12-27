import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import { AuthContext, type AuthApi } from '../auth/useAuth';
import type { ApiError } from '../auth/client';
import type { ApprovalItem, MatchRow, PersonRow } from './client';
import { ApprovalCard, DeactivationRequest } from './Deactivation';
import { MergeDialog, MovesText } from './MergeDialog';
import { MatchPrompt, PersonForm } from './PersonForm';
import {
  approvalsOfSubject,
  canDecide,
  checkDeactivation,
  checkPersonForm,
  checkReason,
  createBody,
  decisionBody,
  duplicateBody,
  EMPTY_PERSON_FORM,
  hasChanges,
  matchName,
  mergeBody,
  problemsFromApi,
  updateBody,
  writeFailureText,
  type PersonFormValues,
} from './rules';

// Synthetic values only (D096, D097): "Test Person 001", "TEST-0001", mobiles in the 0900 range.
const html = (element: ReactElement) => renderToString(element).replaceAll('<!-- -->', '');
const noop = () => undefined;
const auth = {
  state: { status: 'signed-out' },
  reportError: noop,
  refreshAccess: () => Promise.resolve(),
} as unknown as AuthApi;
const withAuth = (element: ReactElement) => (
  <AuthContext.Provider value={auth}>{element}</AuthContext.Provider>
);

const values: PersonFormValues = {
  first_name: ' Test ',
  middle_name: '',
  last_name: 'Person 001 ',
  suffix: '',
  mobile: '09000000010',
  birth_date: '',
};
const match = (n: number, over: Partial<MatchRow> = {}): MatchRow => ({
  id: `PER-00000${String(n)}`,
  first_name: 'Test',
  middle_name: null,
  last_name: `Person ${String(n).padStart(3, '0')}`,
  suffix: null,
  is_active: true,
  row_version: 3,
  ...over,
});
const approval = (over: Partial<ApprovalItem> = {}): ApprovalItem => ({
  id: 'APR-000001',
  kind: 'EMPLOYEE_DEACTIVATION',
  subject_type: 'employees',
  subject_id: 'EMP-000001',
  requested_by: 'USR-0002',
  status: 'pending',
  decided_by: null,
  remark: null,
  row_version: 1,
  created_at: '2026-12-01T08:00:00.000Z',
  ...over,
});

describe('person form rules', () => {
  it('requires first name, last name and mobile before any call', () => {
    expect(Object.keys(checkPersonForm(EMPTY_PERSON_FORM)).sort()).toEqual([
      'first_name',
      'last_name',
      'mobile',
    ]);
    expect(checkPersonForm(values)).toEqual({});
  });
  it('builds a trimmed create body, with the override only when a reason is given', () => {
    const plain = createBody(values);
    expect(plain).toMatchObject({ first_name: 'Test', last_name: 'Person 001', middle_name: null });
    expect('confirm_not_duplicate' in plain).toBe(false);
    expect(createBody(values, ' Different person ')).toMatchObject({
      confirm_not_duplicate: true,
      reason: 'Different person',
    });
  });
  it('sends only the changed fields on edit, with the row version', () => {
    const before = { ...values, first_name: 'Test', last_name: 'Person 001' };
    const body = updateBody(before, { ...before, suffix: 'Jr' }, 4);
    expect(body).toEqual({ row_version: 4, suffix: 'Jr' });
    expect(hasChanges(body)).toBe(true);
    expect(hasChanges(updateBody(before, before, 4))).toBe(false);
  });
  it('builds the duplicate-check key from names, mobile and birth date only', () => {
    expect(Object.keys(duplicateBody(values)).sort()).toEqual([
      'birth_date',
      'first_name',
      'last_name',
      'mobile',
    ]);
  });
  it('checks the reason: required, at most 500 characters', () => {
    expect(checkReason('  ')).toBeDefined();
    expect(checkReason('x'.repeat(501))).toBeDefined();
    expect(checkReason('Different person')).toBeUndefined();
  });
  it('maps API field problems to form fields without echoing a value', () => {
    const error: ApiError = {
      code: 'VALIDATION',
      status: 400,
      fields: [
        { path: 'mobile', code: 'FORMAT', message: 'x' },
        { path: 'reason', code: 'REQUIRED', message: 'x' },
        { path: 'other', code: 'FORMAT', message: 'x' },
      ],
    };
    expect(problemsFromApi(error)).toEqual({
      mobile: 'Check the mobile.',
      reason: 'The reason is required.',
    });
  });
  it('shows one plain text per failure code, never the API message', () => {
    const text = (code: string) => writeFailureText({ code, status: 400 });
    expect(text('CONFLICT')).toContain('changed');
    expect(text('BLOCKED_BY_RULE')).toContain('rule');
    expect(text('NETWORK')).toContain('could not be reached');
    expect(text('SOMETHING')).toBe('Something went wrong. Try again.');
  });
});

describe('match prompt', () => {
  const props = {
    reason: '',
    busy: false,
    onReason: noop,
    onOpen: noop,
    onConfirm: noop,
    onCancel: noop,
  };
  it('lists each match by name and active flag, with open and the different-person confirm', () => {
    const out = html(
      <MatchPrompt {...props} mode="create" matches={[match(1), match(2, { is_active: false })]} />,
    );
    expect(out).toContain('Possible duplicate');
    expect(out).toContain('Test Person 001');
    expect(out).toContain('PER-000001 · Active');
    expect(out).toContain('PER-000002 · Not active');
    expect(out.match(/Open existing person/g)).toHaveLength(2);
    expect(out).toContain('This is a different person');
    expect(out).toContain('Why is this a different person?');
  });
  it('shows no mobile or birth date and no override on the edit form', () => {
    const out = html(<MatchPrompt {...props} mode="info" matches={[match(1)]} />);
    expect(out).not.toContain('0900');
    expect(out).not.toContain('2000-01-01');
    expect(out).not.toContain('This is a different person');
  });
  it('shows the reason problem and says so when there is no match', () => {
    expect(
      html(
        <MatchPrompt
          {...props}
          mode="create"
          matches={[match(1)]}
          reasonProblem="Enter a reason."
        />,
      ),
    ).toContain('Enter a reason.');
    expect(html(<MatchPrompt {...props} mode="create" matches={[]} />)).toContain(
      'No possible duplicate found',
    );
  });
  it('names a match with its middle name and suffix', () => {
    expect(matchName(match(1, { middle_name: 'Q', suffix: 'Jr' }))).toBe('Test Q Person 001 Jr');
  });
});

describe('person form view', () => {
  const person: PersonRow = {
    id: 'PER-000001',
    first_name: 'Test',
    middle_name: null,
    last_name: 'Person 001',
    suffix: null,
    mobile: '09000000010',
    birth_date: null,
    is_active: true,
    merged_into_id: null,
    row_version: 2,
  };
  it('renders the create form with labelled fields and no duplicate button', () => {
    const out = html(withAuth(<PersonForm onSaved={noop} onCancel={noop} onOpenPerson={noop} />));
    expect(out).toContain('New person');
    expect(out).toContain('for="pf-first"');
    expect(out).toContain('Create person');
    expect(out).not.toContain('Check for duplicates');
  });
  it('renders the edit form with the duplicate check button', () => {
    const out = html(
      withAuth(<PersonForm person={person} onSaved={noop} onCancel={noop} onOpenPerson={noop} />),
    );
    expect(out).toContain('Edit person');
    expect(out).toContain('Check for duplicates');
    expect(out).toContain('Save changes');
  });
});

describe('merge', () => {
  const person = { id: 'PER-000001' } as PersonRow;
  it('builds a preview body and a confirm body with both row versions', () => {
    expect(mergeBody(' PER-000002 ')).toEqual({ into_id: 'PER-000002' });
    expect(
      mergeBody('PER-000002', { reason: ' Same person ', rowVersion: 3, intoRowVersion: 5 }),
    ).toEqual({
      into_id: 'PER-000002',
      confirm: true,
      reason: 'Same person',
      row_version: 3,
      into_row_version: 5,
    });
  });
  it('shows what moves, and that nothing moves', () => {
    expect(html(<MovesText moves={{ employee: true, user: true }} />)).toContain(
      'the employee record and the user account',
    );
    expect(html(<MovesText moves={{ employee: false, user: false }} />)).toContain(
      'No employee record or user account moves.',
    );
  });
  it('opens with the survivor field and suggestions, and no confirm before a preview', () => {
    const out = html(
      withAuth(
        <MergeDialog
          person={person}
          suggestions={['PER-000002']}
          onMerged={noop}
          onCancel={noop}
        />,
      ),
    );
    expect(out).toContain('Person ID to keep');
    expect(out).toContain('Use PER-000002');
    expect(out).toContain('Preview the merge');
    expect(out).not.toContain('Confirm the merge');
  });
});

describe('deactivation', () => {
  it('checks the user id pattern and the reason; an employee id comes from the record', () => {
    expect(checkDeactivation('user', 'bad', 'Left the company')).toMatchObject({
      ok: false,
      problems: { subject: expect.stringContaining('USR-0001') as unknown },
    });
    expect(checkDeactivation('user', 'USR-0003', '')).toMatchObject({
      ok: false,
      problems: { reason: 'Enter a reason.' },
    });
    expect(checkDeactivation('employee', 'EMP-000001', ' Resigned ')).toEqual({
      ok: true,
      body: { subject_type: 'employee', subject_id: 'EMP-000001', reason: 'Resigned' },
    });
    expect(checkDeactivation('employee', '', 'Resigned').ok).toBe(false);
  });
  it('never offers approval on the requester’s own request', () => {
    expect(canDecide(approval(), 'USR-0001')).toBe(true);
    expect(canDecide(approval(), 'USR-0002')).toBe(false);
    expect(canDecide(approval({ status: 'withdrawn' }), 'USR-0001')).toBe(false);
    expect(canDecide(approval({ kind: 'DELEGATION' }), 'USR-0001')).toBe(false);
    expect(canDecide(approval(), undefined)).toBe(false);
  });
  it('requires a remark to approve and to reject, and sends the row version', () => {
    expect(decisionBody(approval(), 'approved', ' ').ok).toBe(false);
    expect(decisionBody(approval({ row_version: 7 }), 'rejected', ' Not needed ')).toEqual({
      ok: true,
      body: { row_version: 7, decision: 'rejected', remark: 'Not needed' },
    });
  });
  it('filters the requests of one employee', () => {
    const items = [approval(), approval({ id: 'APR-000002', subject_id: 'EMP-000009' })];
    expect(approvalsOfSubject(items, 'EMP-000001')).toHaveLength(1);
  });
  it('shows approve and reject to another Admin, and none to the requester', () => {
    const asOther = {
      ...auth,
      state: { status: 'signed-in', user: { user_id: 'USR-0001' } },
    } as unknown as AuthApi;
    const card = (me: string | undefined) =>
      html(
        <AuthContext.Provider value={asOther}>
          <ApprovalCard item={approval()} meUserId={me} onDecided={noop} />
        </AuthContext.Provider>,
      );
    expect(card('USR-0001')).toContain('Approve deactivation');
    expect(card('USR-0001')).toContain('Remark (required)');
    const own = card('USR-0002');
    expect(own).not.toContain('Approve deactivation');
    expect(own).toContain('You raised this request');
  });
  it('renders the request panel for an employee and for a typed user', () => {
    const employee = html(
      withAuth(
        <DeactivationRequest
          subjectType="employee"
          subjectId="EMP-000001"
          subjectLabel="Employee TEST-0001"
        />,
      ),
    );
    expect(employee).toContain('Request deactivation');
    expect(employee).toContain('Employee TEST-0001');
    expect(employee).not.toContain('User ID');
    const user = html(withAuth(<DeactivationRequest subjectType="user" subjectId="" />));
    expect(user).toContain('Request a user deactivation');
    expect(user).toContain('User ID');
  });
});

describe('no personal value outside the screen', () => {
  it('uses no storage, console or location write in the People code', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(
        /localStorage|sessionStorage|console\.|history\.pushState|location\.(hash|search)\s*=/,
      );
    }
  });
});
