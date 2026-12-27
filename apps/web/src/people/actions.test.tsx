import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import { AuthContext, type AuthApi } from '../auth/useAuth';
import type { ApiError, ApiResult } from '../auth/client';
import {
  peopleApi,
  peopleWriteApi,
  type ApprovalItem,
  type EmployeeDetail,
  type MatchRow,
  type MergeAnswer,
  type PersonRow,
} from './client';
import {
  ApprovalCard,
  DeactivationQueue,
  DeactivationRequest,
  EmployeeApprovals,
} from './Deactivation';
import { MergeDialog, MovesText } from './MergeDialog';
import { PeopleScreen } from './PeopleScreen';
import { MatchPrompt, PersonForm } from './PersonForm';
import { PersonView } from './PersonView';
import {
  approvalsOfSubject,
  canApprove,
  canDecide,
  checkDeactivation,
  checkPersonForm,
  checkReason,
  createBody,
  decisionBody,
  duplicateBody,
  EMPTY_PERSON_FORM,
  hasChanges,
  isOwnRecord,
  matchName,
  mergeBody,
  problemsFromApi,
  updateBody,
  writeFailureText,
  type PersonFormValues,
} from './rules';
import { mount, type Screen } from './testDom';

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
  decided_at: null,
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
  it('names the problem of a VALIDATION that no field on the screen can highlight', () => {
    const text = (path: string) =>
      writeFailureText({
        code: 'VALIDATION',
        status: 400,
        fields: [{ path, code: 'VALUE', message: 'server text' }],
      });
    expect(text('subject_id')).toContain('cannot be deactivated');
    expect(text('id')).toContain('cannot be merged');
    expect(text('reason')).toContain('Check the reason');
    expect(text('remark')).toContain('Check the remark');
    for (const path of ['subject_id', 'id', 'reason', 'remark']) {
      expect(text(path)).not.toContain('highlighted');
      expect(text(path)).not.toContain('server text');
    }
    expect(text('mobile')).toContain('highlighted');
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
  it('never offers approval on the Admin’s own record, whoever raised the request (T6)', () => {
    const me = { user_id: 'USR-0001', hr_employee_no: 'TEST-0001' };
    const mine = approval({ subject_type: 'users', subject_id: 'USR-0001' });
    expect(isOwnRecord(mine, me, undefined)).toBe(true);
    expect(isOwnRecord({ ...mine, subject_id: 'USR-0003' }, me, undefined)).toBe(false);
    expect(isOwnRecord(approval(), me, 'TEST-0001')).toBe(true);
    expect(isOwnRecord(approval(), me, 'TEST-0002')).toBe(false);
    // Not known yet (the employee is still loading, or could not be read): not offered either.
    expect(isOwnRecord(approval(), me, undefined)).toBeUndefined();
    expect(isOwnRecord(mine, undefined, undefined)).toBeUndefined();
    expect(canApprove(approval(), 'USR-0001', false)).toBe(true);
    expect(canApprove(approval(), 'USR-0001', true)).toBe(false);
    expect(canApprove(approval(), 'USR-0001', undefined)).toBe(false);
    expect(canApprove(approval(), 'USR-0002', false)).toBe(false);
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
          <ApprovalCard item={approval()} meUserId={me} ownRecord={false} onDecided={noop} />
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

// Behaviour: the real components run in React on the small document of testDom.ts; only the calls
// of the API client are replaced.
describe('behaviour of the People actions', () => {
  const signedIn = {
    ...auth,
    state: {
      status: 'signed-in',
      user: {
        user_id: 'USR-0001',
        hr_employee_no: 'TEST-0001',
        short_name: 'Test Admin',
        role_code: 'ADMIN',
      },
    },
  } as unknown as AuthApi;
  const person = (n: number, over: Partial<PersonRow> = {}): PersonRow => ({
    ...match(n),
    mobile: `0900000001${String(n)}`,
    birth_date: null,
    merged_into_id: null,
    ...over,
  });
  const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data });
  const failed = (code: string, status: number, path?: string, message = 'server text') => ({
    ok: false as const,
    error: {
      code,
      status,
      ...(path === undefined ? {} : { fields: [{ path, code: 'VALUE', message }] }),
    },
  });
  let screen: Screen | undefined;
  const open = async (element: ReactElement): Promise<Screen> => {
    screen = await mount(<AuthContext.Provider value={signedIn}>{element}</AuthContext.Provider>);
    return screen;
  };
  beforeEach(() => {
    // No test may reach the network: a call that is not replaced fails the test.
    vi.stubGlobal('fetch', () => {
      throw new Error('unexpected call');
    });
  });
  afterEach(async () => {
    await screen?.unmount();
    screen = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('merge (T5)', () => {
    const answer = (into: MatchRow, merged = false): MergeAnswer => ({
      merged,
      from: match(1, { row_version: 4 }),
      into,
      moves: { employee: true, user: false },
    });
    const dialog = (onMerged: () => void = noop) => (
      <MergeDialog
        person={person(1)}
        suggestions={['PER-000002', 'PER-000003']}
        onMerged={onMerged}
        onCancel={noop}
      />
    );

    it('confirms the previewed person with the reason and both row versions', async () => {
      const merge = vi
        .spyOn(peopleWriteApi, 'merge')
        .mockResolvedValueOnce(ok(answer(match(2, { row_version: 7 }))))
        .mockResolvedValueOnce(ok(answer(match(2), true)));
      const onMerged = vi.fn();
      const s = await open(dialog(onMerged));
      await s.type('merge-into', 'PER-000002');
      await s.click('Preview the merge');
      expect(s.text()).toContain('Test Person 002');
      expect(s.text()).toContain('the employee record');
      await s.click('Confirm the merge');
      expect(s.text()).toContain('Enter a reason.');
      expect(merge).toHaveBeenCalledTimes(1);
      await s.type('merge-reason', 'Same person');
      await s.click('Confirm the merge');
      expect(merge).toHaveBeenLastCalledWith('PER-000001', {
        into_id: 'PER-000002',
        confirm: true,
        reason: 'Same person',
        row_version: 4,
        into_row_version: 7,
      });
      expect(onMerged).toHaveBeenCalledTimes(1);
    });
    it('locks the survivor while the preview loads, and sends the previewed id, not the field', async () => {
      let reply: (r: ApiResult<MergeAnswer>) => void = noop;
      const merge = vi.spyOn(peopleWriteApi, 'merge').mockReturnValueOnce(
        new Promise((resolve) => {
          reply = resolve;
        }),
      );
      const s = await open(dialog());
      await s.type('merge-into', 'PER-000002');
      await s.click('Preview the merge');
      expect(s.field('merge-into').readOnly).toBe(true);
      expect(s.button('Use PER-000003').disabled).toBe(true);
      // An edit that still gets through (a queued event) changes nothing.
      await s.type('merge-into', 'PER-000003');
      expect(s.field('merge-into').value).toBe('PER-000002');
      // The server names the survivor; the confirm follows the preview, whatever the field holds.
      await s.run(() => {
        reply(ok(answer(match(5, { row_version: 9 }))));
      });
      expect(s.field('merge-into').readOnly).toBe(false);
      merge.mockResolvedValueOnce(ok(answer(match(5), true)));
      await s.type('merge-reason', 'Same person');
      await s.click('Confirm the merge');
      expect(merge.mock.lastCall?.[1]).toMatchObject({
        into_id: 'PER-000005',
        into_row_version: 9,
      });
    });
    it('drops the preview when another survivor is chosen', async () => {
      vi.spyOn(peopleWriteApi, 'merge').mockResolvedValueOnce(ok(answer(match(2))));
      const s = await open(dialog());
      await s.type('merge-into', 'PER-000002');
      await s.click('Preview the merge');
      expect(s.has('Confirm the merge')).toBe(true);
      await s.click('Use PER-000003');
      expect(s.has('Confirm the merge')).toBe(false);
    });
    it('shows the refusal when both persons already have an employee, with no confirm', async () => {
      const refusal =
        'Both persons already have an employee record or a user account; resolve this first.';
      const merge = vi
        .spyOn(peopleWriteApi, 'merge')
        .mockResolvedValueOnce(failed('VALIDATION', 400, 'into_id', refusal));
      const onMerged = vi.fn();
      const s = await open(dialog(onMerged));
      await s.click('Use PER-000002');
      await s.click('Preview the merge');
      expect(s.text()).toContain(refusal);
      expect(s.has('Confirm the merge')).toBe(false);
      expect(merge).toHaveBeenCalledTimes(1);
      expect(onMerged).not.toHaveBeenCalled();
    });
    it('shows the conflict text on a stale version and does not report a merge', async () => {
      vi.spyOn(peopleWriteApi, 'merge')
        .mockResolvedValueOnce(ok(answer(match(2))))
        .mockResolvedValueOnce(failed('CONFLICT', 409));
      const onMerged = vi.fn();
      const s = await open(dialog(onMerged));
      await s.click('Use PER-000002');
      await s.click('Preview the merge');
      await s.type('merge-reason', 'Same person');
      await s.click('Confirm the merge');
      expect(s.text()).toContain('This record changed or the request was already made.');
      expect(onMerged).not.toHaveBeenCalled();
    });
    it('says that an inactive person cannot be merged', async () => {
      vi.spyOn(peopleWriteApi, 'merge').mockResolvedValueOnce(failed('VALIDATION', 400, 'id'));
      const s = await open(dialog());
      await s.click('Use PER-000002');
      await s.click('Preview the merge');
      expect(s.text()).toContain('cannot be merged');
      expect(s.text()).not.toContain('highlighted');
    });
  });

  describe('match prompt (D006)', () => {
    const fill = async (s: Screen) => {
      await s.type('pf-first', 'Test');
      await s.type('pf-last', 'Person 001');
      await s.type('pf-mobile', '09000000010');
    };
    const conflictThenMatch = () => {
      const create = vi
        .spyOn(peopleWriteApi, 'createPerson')
        .mockResolvedValue(failed('CONFLICT', 409));
      vi.spyOn(peopleWriteApi, 'duplicateCheck').mockResolvedValue(
        ok({ possible_matches: [match(1)] }),
      );
      return create;
    };
    const form = <PersonForm onSaved={noop} onCancel={noop} onOpenPerson={noop} />;

    it('moves focus to the prompt and announces it', async () => {
      conflictThenMatch();
      const s = await open(form);
      await fill(s);
      await s.submit();
      expect(s.focusedId()).toBe('match-title');
      expect(s.alerts().join(' ')).toContain('Possible duplicate');
    });
    it.each([
      ['pf-first', 'Other'],
      ['pf-last', 'Person 777'],
      ['pf-mobile', '09000000777'],
      ['pf-birth', '2000-01-01'],
    ])('withdraws the override and its reason when %s is edited', async (field, value) => {
      const create = conflictThenMatch();
      const s = await open(form);
      await fill(s);
      await s.submit();
      await s.type('override-reason', 'Different person');
      await s.type(field, value);
      expect(s.has('This is a different person')).toBe(false);
      // The new values are checked again: a plain create, with no override and no old reason.
      await s.submit();
      expect(create).toHaveBeenCalledTimes(2);
      expect(create.mock.lastCall?.[0]).not.toHaveProperty('confirm_not_duplicate');
      expect(s.field('override-reason').value).toBe('');
    });
    it('does not accept an edit while the check runs', async () => {
      let reply: (r: ApiResult<PersonRow>) => void = noop;
      vi.spyOn(peopleWriteApi, 'createPerson').mockReturnValueOnce(
        new Promise((resolve) => {
          reply = resolve;
        }),
      );
      vi.spyOn(peopleWriteApi, 'duplicateCheck').mockResolvedValue(
        ok({ possible_matches: [match(1)] }),
      );
      const s = await open(form);
      await fill(s);
      await s.submit();
      expect(s.field('pf-mobile').readOnly).toBe(true);
      await s.type('pf-mobile', '09000000777');
      expect(s.field('pf-mobile').value).toBe('09000000010');
      await s.run(() => {
        reply(failed('CONFLICT', 409));
      });
      expect(s.has('This is a different person')).toBe(true);
    });
    it('sends the override with the reason for the checked values', async () => {
      const create = conflictThenMatch();
      const s = await open(form);
      await fill(s);
      await s.submit();
      await s.type('override-reason', 'Different person');
      await s.click('This is a different person');
      expect(create.mock.lastCall?.[0]).toMatchObject({
        first_name: 'Test',
        mobile: '09000000010',
        confirm_not_duplicate: true,
        reason: 'Different person',
      });
    });
  });

  describe('person record', () => {
    const capabilities = ['PERM-061', 'PERM-110', 'PERM-114'].map((perm) => ({
      perm,
      scope: 'all' as const,
    }));
    it('reads the person again when an edit is cancelled after a conflict', async () => {
      const read = vi
        .spyOn(peopleApi, 'person')
        .mockResolvedValueOnce(ok(person(1)))
        .mockResolvedValueOnce(ok(person(1, { last_name: 'Person 001 New', row_version: 9 })));
      const update = vi
        .spyOn(peopleWriteApi, 'updatePerson')
        .mockResolvedValue(failed('CONFLICT', 409));
      const s = await open(
        <PersonView
          id="PER-000001"
          capabilities={capabilities}
          onBack={noop}
          onOpenPerson={noop}
          onChanged={noop}
        />,
      );
      await s.click('Edit person');
      await s.type('pf-suffix', 'Jr');
      await s.submit();
      expect(s.text()).toContain('This record changed');
      await s.click('Cancel');
      expect(read).toHaveBeenCalledTimes(2);
      expect(s.text()).toContain('Test Person 001 New');
      await s.click('Edit person');
      await s.type('pf-suffix', 'Jr');
      await s.submit();
      expect(update.mock.lastCall?.[1]).toEqual({ row_version: 9, suffix: 'Jr' });
    });
    it('opens an existing person from the edit form as a record, not as its edit form', async () => {
      vi.spyOn(peopleApi, 'persons').mockResolvedValue(ok([]));
      vi.spyOn(peopleApi, 'locations').mockResolvedValue(ok([]));
      vi.spyOn(peopleApi, 'positions').mockResolvedValue(ok([]));
      vi.spyOn(peopleApi, 'person').mockImplementation((id) =>
        Promise.resolve(ok(person(id === 'PER-000001' ? 1 : 2))),
      );
      vi.spyOn(peopleWriteApi, 'createPerson').mockResolvedValue(ok(person(1)));
      vi.spyOn(peopleWriteApi, 'duplicateCheck').mockResolvedValue(
        ok({ possible_matches: [match(2)] }),
      );
      // One employee, so the list (with its New person button) is shown and not the empty state.
      vi.spyOn(peopleApi, 'employees').mockResolvedValue(
        ok([{ id: 'EMP-000001', person_id: 'PER-000001', hr_employee_no: 'TEST-0001' }] as never),
      );
      const s = await open(<PeopleScreen capabilities={capabilities} />);
      await s.click('New person');
      await s.type('pf-first', 'Test');
      await s.type('pf-last', 'Person 001');
      await s.type('pf-mobile', '09000000011');
      await s.submit();
      await s.click('Edit person');
      await s.click('Check for duplicates');
      await s.click('Open existing person');
      expect(s.text()).toContain('Test Person 002');
      expect(s.has('Edit person')).toBe(true);
      expect(s.has('Save changes')).toBe(false);
    });
  });

  describe('deactivation (T6)', () => {
    const employee = (hr: string) => ({ id: 'EMP-000001', hr_employee_no: hr }) as EmployeeDetail;
    const queue = async (item: ApprovalItem) => {
      vi.spyOn(peopleWriteApi, 'approvals').mockResolvedValue(ok([item]));
      return open(<DeactivationQueue canRequest={false} />);
    };
    it('offers Approve on another person’s record', async () => {
      vi.spyOn(peopleApi, 'employee').mockResolvedValue(ok(employee('TEST-0002')));
      const s = await queue(approval());
      expect(s.has('Approve deactivation')).toBe(true);
      expect(s.has('Reject')).toBe(true);
    });
    it('hides Approve when another Admin asks to deactivate my user', async () => {
      const s = await queue(approval({ subject_type: 'users', subject_id: 'USR-0001' }));
      expect(s.has('Approve deactivation')).toBe(false);
      expect(s.text()).toContain('This request is about your own record.');
      // The subject may still reject (PLAN section 15 item 21(j)).
      expect(s.has('Reject')).toBe(true);
    });
    it('hides Approve when another Admin asks to deactivate my employee record', async () => {
      vi.spyOn(peopleApi, 'employee').mockResolvedValue(ok(employee('TEST-0001')));
      const s = await queue(approval());
      expect(s.has('Approve deactivation')).toBe(false);
      expect(s.text()).toContain('This request is about your own record.');
    });
    it('hides Approve while the employee cannot be read, and offers a retry', async () => {
      vi.spyOn(peopleApi, 'employee')
        .mockResolvedValueOnce(failed('NETWORK', 0))
        .mockResolvedValueOnce(ok(employee('TEST-0002')));
      const s = await queue(approval());
      expect(s.has('Approve deactivation')).toBe(false);
      await s.click('Try again');
      expect(s.has('Approve deactivation')).toBe(true);
    });
    it('shows the requests of every status on the profile, with their decisions', async () => {
      const read = vi.spyOn(peopleWriteApi, 'approvals').mockResolvedValue(
        ok([
          approval({ remark: 'Resigned' }),
          approval({
            id: 'APR-000002',
            status: 'rejected',
            decided_by: 'USR-0003',
            decided_at: '2026-12-03T08:00:00.000Z',
            remark: 'Still employed',
          }),
          approval({ id: 'APR-000003', subject_id: 'EMP-000009', remark: 'Someone else' }),
        ]),
      );
      const s = await open(<EmployeeApprovals employeeId="EMP-000001" />);
      expect(read).toHaveBeenCalledWith(undefined, undefined);
      expect(s.text()).toContain('Pending · requested 2026-12-01 · Reason: Resigned');
      expect(s.text()).toContain(
        'Rejected · requested 2026-12-01 · decided 2026-12-03 by USR-0003 · Remark: Still employed',
      );
      expect(s.text()).not.toContain('Someone else');
    });
  });
});
