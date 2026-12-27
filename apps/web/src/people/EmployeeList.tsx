import { DataTable, LoadMore } from '../admin/ScreenFrame';
import { filterEmployees, fullName, nameOf, type ListFilters, type StatusFilter } from './rules';
import type { EmployeeRow, NamedRow, PersonRow } from './client';

const FIELD =
  'min-h-touch w-full rounded-lg border border-input-line bg-surface px-3 text-sm md:w-auto';
const BTN = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';

export const STATUS_TEXT: Record<'active' | 'deactivated', string> = {
  active: 'Active',
  deactivated: 'Deactivated',
};

/** The search and filter row. Works on the pages already loaded (plan L(e) A). */
export function ListFilterBar({
  filters,
  locations,
  onChange,
}: {
  filters: ListFilters;
  locations: readonly NamedRow[];
  onChange: (next: ListFilters) => void;
}) {
  return (
    <form
      role="search"
      aria-label="Filter employees"
      className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-end"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold md:min-w-64">
        Search name or HR number
        <input
          type="search"
          value={filters.search}
          onChange={(event) => {
            onChange({ ...filters, search: event.target.value });
          }}
          className={FIELD}
          autoComplete="off"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Status
        <select
          value={filters.status}
          onChange={(event) => {
            onChange({ ...filters, status: event.target.value as StatusFilter });
          }}
          className={FIELD}
        >
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Location
        <select
          value={filters.locationId}
          onChange={(event) => {
            onChange({ ...filters, locationId: event.target.value });
          }}
          className={FIELD}
        >
          <option value="">All locations</option>
          {locations.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
    </form>
  );
}

/**
 * The employee list: cards on a phone, a table from tablet width. The count line says how many
 * records are loaded, because the search works on those only.
 */
export function EmployeeListView({
  employees,
  persons,
  locations,
  filters,
  nextCursor,
  moreFailed,
  loadingMore,
  onOpen,
  onMore,
}: {
  employees: readonly EmployeeRow[];
  persons: ReadonlyMap<string, PersonRow>;
  locations: ReadonlyMap<string, NamedRow>;
  filters: ListFilters;
  nextCursor: string | undefined;
  moreFailed: boolean;
  loadingMore: boolean;
  onOpen: (id: string) => void;
  onMore: () => void;
}) {
  const shown = filterEmployees(employees, persons, filters);
  const nameFor = (row: EmployeeRow) => fullName(persons.get(row.person_id)) ?? row.hr_employee_no;
  return (
    <div className="flex flex-col gap-3">
      <p role="status" aria-live="polite" className="text-sm text-ink-secondary">
        Showing {shown.length} of {employees.length} loaded
        {nextCursor === undefined ? '.' : '. More records are available: load them to search them.'}
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-ink-secondary">No employee matches the filters.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2 lg:hidden" aria-label="Employees">
            {shown.map((row) => (
              <li key={row.id} className="rounded-lg border border-card-line bg-surface p-3">
                <button
                  type="button"
                  data-employee-id={row.id}
                  onClick={() => {
                    onOpen(row.id);
                  }}
                  className="min-h-touch w-full text-left"
                >
                  <span className="block font-bold">{nameFor(row)}</span>
                  <span className="block text-sm text-ink-secondary">
                    {row.hr_employee_no} · {nameOf(locations, row.location_id)}
                  </span>
                  <span className="block text-sm text-ink-secondary">
                    {STATUS_TEXT[row.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden lg:block">
            <DataTable
              caption="Employees"
              columns={['Name', 'HR number', 'Location', 'Status', '']}
              rows={shown.map((row) => [
                nameFor(row),
                row.hr_employee_no,
                nameOf(locations, row.location_id),
                STATUS_TEXT[row.status],
                <button
                  key="open"
                  type="button"
                  data-employee-id={row.id}
                  className={BTN}
                  aria-label={`Open ${nameFor(row)}`}
                  onClick={() => {
                    onOpen(row.id);
                  }}
                >
                  Open
                </button>,
              ])}
            />
          </div>
        </>
      )}
      {moreFailed && (
        <p role="alert" className="text-sm font-semibold text-danger">
          The next page could not be loaded. The records already shown are kept.
        </p>
      )}
      {loadingMore ? (
        <p role="status" className="text-sm text-ink-muted">
          Loading more
        </p>
      ) : (
        <LoadMore nextCursor={nextCursor} onMore={onMore} />
      )}
    </div>
  );
}
