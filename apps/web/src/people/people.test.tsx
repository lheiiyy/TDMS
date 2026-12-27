import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ReactElement } from 'react';
import type { EmployeeDetail, EmployeeRow, NamedRow, PersonRow } from './client';
import { EmployeeListView, ListFilterBar } from './EmployeeList';
import { EmployeeProfileView } from './EmployeeProfile';
import {
  filterEmployees,
  fullName,
  hasWriteAction,
  indexById,
  maskValue,
  NO_FILTERS,
} from './rules';

const html = (element: ReactElement) => renderToString(element).replaceAll('<!-- -->', '');
const noop = () => undefined;

const person = (n: number, over: Partial<PersonRow> = {}): PersonRow => ({
  id: `PER-${String(n)}`,
  first_name: 'Test',
  middle_name: null,
  last_name: `Person ${String(n).padStart(3, '0')}`,
  suffix: null,
  mobile: `0900000${String(n).padStart(4, '0')}`,
  birth_date: '2000-01-01',
  is_active: true,
  merged_into_id: null,
  row_version: 1,
  ...over,
});
const employee = (n: number, over: Partial<EmployeeRow> = {}): EmployeeRow => ({
  id: `EMP-${String(n)}`,
  person_id: `PER-${String(n)}`,
  hr_employee_no: `TEST-${String(n).padStart(4, '0')}`,
  location_id: 'LOC-1',
  position_id: 'POS-1',
  employment_type: null,
  agency_name: null,
  status: 'active',
  date_hired: '2026-01-05',
  regularization_date: null,
  date_separated: null,
  row_version: 1,
  ...over,
});
const LOCS: NamedRow[] = [
  { id: 'LOC-1', name: 'Test Store One' },
  { id: 'LOC-2', name: 'Test Store Two' },
];
const persons = indexById([person(1), person(2)]);
const employees = [employee(1), employee(2, { status: 'deactivated', location_id: 'LOC-2' })];

describe('rules', () => {
  it('joins the name from the person', () => {
    expect(fullName(persons.get('PER-1'))).toBe('Test Person 001');
    expect(fullName(undefined)).toBeUndefined();
  });
  it('searches name and HR number on the loaded rows', () => {
    const f = (search: string) =>
      filterEmployees(employees, persons, { ...NO_FILTERS, search }).map((e) => e.id);
    expect(f('person 002')).toEqual(['EMP-2']);
    expect(f('test-0001')).toEqual(['EMP-1']);
    expect(f('nobody')).toEqual([]);
  });
  it('filters by status and location', () => {
    expect(
      filterEmployees(employees, persons, { ...NO_FILTERS, status: 'deactivated' }).map(
        (e) => e.id,
      ),
    ).toEqual(['EMP-2']);
    expect(
      filterEmployees(employees, persons, { ...NO_FILTERS, locationId: 'LOC-1' }).map((e) => e.id),
    ).toEqual(['EMP-1']);
  });
  it('masks a value without showing its length beyond ten', () => {
    expect(maskValue('09000000001234567')).toHaveLength(10);
    expect(maskValue(null)).toBe('Not recorded');
  });
  it('shows write actions only for Admin permissions', () => {
    expect(hasWriteAction(['PERM-061'])).toBe(false);
    expect(hasWriteAction(['PERM-061', 'PERM-110'])).toBe(true);
  });
});

describe('employee list', () => {
  const view = (props: Partial<Parameters<typeof EmployeeListView>[0]> = {}) =>
    html(
      <EmployeeListView
        employees={employees}
        persons={persons}
        locations={indexById(LOCS)}
        filters={NO_FILTERS}
        nextCursor={undefined}
        moreFailed={false}
        loadingMore={false}
        onOpen={noop}
        onMore={noop}
        {...props}
      />,
    );
  it('shows names, HR numbers, locations and statuses and the loaded count', () => {
    const out = view();
    expect(out).toContain('Test Person 001');
    expect(out).toContain('TEST-0002');
    expect(out).toContain('Test Store Two');
    expect(out).toContain('Deactivated');
    expect(out).toContain('Showing 2 of 2 loaded.');
  });
  it('offers cards on a phone and a table from tablet width, with no page-level sideways scroll', () => {
    const out = view();
    expect(out).toContain('lg:hidden');
    expect(out).toContain('hidden lg:block');
    expect(out).toContain('<caption class="sr-only">Employees</caption>');
    expect(out).toContain('overflow-x-auto');
  });
  it('says more records can be loaded and offers Load more', () => {
    const out = view({ nextCursor: 'EMP-2' });
    expect(out).toContain('Load more');
    expect(out).toContain('load them to search them');
  });
  it('shows the empty filter text and a failed next page without hiding the rows', () => {
    expect(view({ filters: { ...NO_FILTERS, search: 'zzz' } })).toContain(
      'No employee matches the filters.',
    );
    const out = view({ moreFailed: true });
    expect(out).toContain('role="alert"');
    expect(out).toContain('Test Person 001');
  });
  it('falls back to the HR number while the person is not loaded', () => {
    expect(view({ persons: new Map() })).toContain('TEST-0001');
  });
  it('gives the filter fields accessible names', () => {
    const out = html(<ListFilterBar filters={NO_FILTERS} locations={LOCS} onChange={noop} />);
    expect(out).toContain('Search name or HR number');
    expect(out).toContain('Status');
    expect(out).toContain('Test Store One');
    expect(out).toContain('role="search"');
  });
});

describe('employee profile', () => {
  const detail: EmployeeDetail = {
    ...employee(1),
    assignments: [
      {
        id: 'ASG-1',
        location_id: 'LOC-1',
        position_id: 'POS-1',
        effective_from: '2026-01-05',
        effective_to: null,
        reason: null,
      },
    ],
  };
  const view = (p: PersonRow | null = person(1)) =>
    html(
      <EmployeeProfileView
        employee={detail}
        person={p ?? undefined}
        locations={indexById(LOCS)}
        positions={indexById([{ id: 'POS-1', name: 'Test Position' }])}
        onBack={noop}
      />,
    );
  it('masks mobile, birth date and HR number until Show is tapped', () => {
    const out = view();
    expect(out).not.toContain('0900000');
    expect(out).not.toContain('2000-01-01');
    expect(out).not.toContain('TEST-0001<');
    expect(out).toContain('Show Mobile');
    expect(out).toContain('Show Birth date');
    expect(out).toContain('Show HR number');
  });
  it('shows employment, assignment and the current status', () => {
    const out = view();
    expect(out).toContain('Test Store One');
    expect(out).toContain('Test Position');
    expect(out).toContain('(current)');
    expect(out).toContain('Active');
  });
  it('has no write action in this PR and a not-shown note when the person is missing', () => {
    expect(view()).not.toContain('Deactivate');
    expect(view(null)).toContain('The person record could not be shown.');
  });
});
