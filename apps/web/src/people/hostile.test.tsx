import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import { AuthContext, type AuthApi } from '../auth/useAuth';
import { expectPlainText, HOSTILE } from '../hostile';
import {
  peopleApi,
  type EmployeeDetail,
  type EmployeeRow,
  type MatchRow,
  type PersonRow,
} from './client';
import { EmployeeListView } from './EmployeeList';
import { EmployeeProfileView } from './EmployeeProfile';
import { MergeDialog } from './MergeDialog';
import { MatchPrompt } from './PersonForm';
import { PersonView } from './PersonView';
import { indexById, NO_FILTERS } from './rules';
import { mount, type Screen } from './testDom';

// FS-40-XSSTEST (PLAN 15 item 25(f)): a hostile person, employee or store name shows as plain text.
const html = (element: ReactElement) => renderToString(element);
const noop = () => undefined;
const auth = {
  state: { status: 'signed-out' },
  reportError: noop,
  refreshAccess: () => Promise.resolve(),
} as unknown as AuthApi;

const person = (hostile: string): PersonRow => ({
  id: 'PER-000001',
  first_name: hostile,
  middle_name: hostile,
  last_name: hostile,
  suffix: hostile,
  mobile: '09000000001',
  birth_date: '2000-01-01',
  is_active: true,
  merged_into_id: null,
  row_version: 1,
});
const employee = (hostile: string): EmployeeRow => ({
  id: 'EMP-000001',
  person_id: 'PER-000001',
  hr_employee_no: hostile,
  location_id: 'LOC-1',
  position_id: 'POS-1',
  employment_type: null,
  agency_name: hostile,
  status: 'active',
  date_hired: '2026-01-05',
  regularization_date: null,
  date_separated: null,
  row_version: 1,
});

describe.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
  'hostile name %s',
  (_label, hostile) => {
    it('shows in the employee list as text', () => {
      const out = html(
        <EmployeeListView
          employees={[employee('TEST-0001')]}
          persons={indexById([person(hostile)])}
          locations={indexById([{ id: 'LOC-1', name: hostile }])}
          filters={NO_FILTERS}
          nextCursor={undefined}
          moreFailed={false}
          loadingMore={false}
          onOpen={noop}
          onMore={noop}
        />,
      );
      expectPlainText(out, hostile, 'employee list name and store');
    });
    it('shows in the employee profile as text', () => {
      const detail: EmployeeDetail = { ...employee(hostile), assignments: [] };
      const out = html(
        <EmployeeProfileView
          employee={detail}
          person={person(hostile)}
          locations={indexById([{ id: 'LOC-1', name: hostile }])}
          positions={indexById([{ id: 'POS-1', name: hostile }])}
          onBack={noop}
        />,
      );
      expectPlainText(out, hostile, 'employee profile');
    });
    it('shows in the duplicate match prompt as text', () => {
      const match: MatchRow = {
        id: 'PER-000002',
        first_name: hostile,
        middle_name: hostile,
        last_name: hostile,
        suffix: hostile,
        is_active: true,
        row_version: 1,
      };
      const out = html(
        <MatchPrompt
          mode="create"
          matches={[match]}
          reason=""
          busy={false}
          onReason={noop}
          onOpen={noop}
          onConfirm={noop}
          onCancel={noop}
        />,
      );
      expectPlainText(out, hostile, 'match prompt');
    });
    it('shows in the merge dialog as text', () => {
      // The dialog names no person before a preview; the hostile id suggestion is shown as text.
      const out = html(
        <AuthContext.Provider value={auth}>
          <MergeDialog
            person={person(hostile)}
            suggestions={[hostile]}
            onMerged={noop}
            onCancel={noop}
          />
        </AuthContext.Provider>,
      );
      expectPlainText(out, hostile, 'merge dialog');
    });
  },
);

describe('person record (mounted)', () => {
  let screen: Screen | undefined;
  afterEach(async () => {
    await screen?.unmount();
    screen = undefined;
    vi.restoreAllMocks();
  });
  it.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
    'shows hostile name %s as text, with no element made from it',
    async (_l, hostile) => {
      vi.spyOn(peopleApi, 'person').mockResolvedValue({ ok: true, data: person(hostile) });
      screen = await mount(
        <AuthContext.Provider value={auth}>
          <PersonView
            id="PER-000001"
            capabilities={[]}
            onBack={noop}
            onOpenPerson={noop}
            onChanged={noop}
          />
        </AuthContext.Provider>,
      );
      expect(screen.text()).toContain(hostile);
    },
  );
});
