// FS-39 PR 1: pure helpers of the employee list (no I/O). The search and the filters work on the
// pages already loaded (plan L(e) A); the name comes from the person (plan L(g) A).
import type { EmployeeRow, NamedRow, PersonRow } from './client';

export type StatusFilter = 'all' | 'active' | 'deactivated';

export interface ListFilters {
  readonly search: string;
  readonly status: StatusFilter;
  readonly locationId: string;
}

export const NO_FILTERS: ListFilters = { search: '', status: 'all', locationId: '' };

export function fullName(person: PersonRow | undefined): string | undefined {
  if (person === undefined) return undefined;
  const parts = [person.first_name, person.middle_name, person.last_name, person.suffix];
  return parts.filter((part): part is string => part !== null && part.trim() !== '').join(' ');
}

export function indexById<T extends { readonly id: string }>(rows: readonly T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.id, row]));
}

/** The employees that match the search (name or HR number), the status and the location. */
export function filterEmployees(
  employees: readonly EmployeeRow[],
  persons: ReadonlyMap<string, PersonRow>,
  filters: ListFilters,
): EmployeeRow[] {
  const needle = filters.search.trim().toLowerCase();
  return employees.filter((employee) => {
    if (filters.status !== 'all' && employee.status !== filters.status) return false;
    if (filters.locationId !== '' && employee.location_id !== filters.locationId) return false;
    if (needle === '') return true;
    const name = fullName(persons.get(employee.person_id))?.toLowerCase() ?? '';
    return name.includes(needle) || employee.hr_employee_no.toLowerCase().includes(needle);
  });
}

export function nameOf(rows: ReadonlyMap<string, NamedRow>, id: string): string {
  return rows.get(id)?.name ?? id;
}

/** A value hidden until the viewer taps "Show": a convenience, not a control (plan L(c)). */
export function maskValue(value: string | null): string {
  if (value === null || value === '') return 'Not recorded';
  return '•'.repeat(Math.min(value.length, 10));
}

/**
 * True while a loaded employee has no person yet and more persons can be loaded. The two lists
 * page independently, so names are joined by loading persons until nothing is missing.
 */
export function needsMorePersons(
  employees: readonly EmployeeRow[],
  persons: ReadonlyMap<string, PersonRow>,
  personsNextCursor: string | undefined,
): boolean {
  return personsNextCursor !== undefined && employees.some((row) => !persons.has(row.person_id));
}
