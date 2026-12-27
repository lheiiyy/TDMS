import { useEffect, useMemo, useRef, useState } from 'react';
import type { Capability } from '../auth/client';
import { FailedState, ScreenFrame, TITLE_CLASS } from '../admin/ScreenFrame';
import { usePaged } from '../admin/paging';
import { useLoad } from '../admin/useLoad';
import { peopleApi, type NamedRow } from './client';
import { EmployeeListView, ListFilterBar } from './EmployeeList';
import { EmployeeProfileView } from './EmployeeProfile';
import { indexById, needsMorePersons, NO_FILTERS, type ListFilters } from './rules';

function namedMap(rows: readonly NamedRow[] | undefined): ReadonlyMap<string, NamedRow> {
  return indexById(rows ?? []);
}

/** The employee profile screen: loads one employee, its person and the names it shows. */
function ProfileScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const employee = useLoad(() => peopleApi.employee(id), `employee:${id}`);
  const personId = employee.state.status === 'ready' ? employee.state.data.person_id : '';
  const person = useLoad(
    () => (personId === '' ? new Promise<never>(() => undefined) : peopleApi.person(personId)),
    `person:${personId}`,
  );
  const locations = useLoad(() => peopleApi.locations(), 'people-locations');
  const positions = useLoad(() => peopleApi.positions(), 'people-positions');
  const namesFailed = locations.state.status === 'error' || positions.state.status === 'error';
  const reloadNames = () => {
    if (locations.state.status === 'error') locations.reload();
    if (positions.state.status === 'error') positions.reload();
  };
  const personStatus = personId === '' ? 'loading' : person.state.status;
  if (employee.state.status === 'loading') {
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  }
  if (employee.state.status === 'error') {
    return (
      <div className="flex flex-col gap-3">
        <FailedState
          error={employee.state.error}
          text={employee.state.error.status === 404 ? 'This employee was not found.' : undefined}
          onRetry={employee.reload}
        />
        <button
          type="button"
          onClick={onBack}
          className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
        >
          Back to the list
        </button>
      </div>
    );
  }
  return (
    <>
      {namesFailed && (
        <div role="alert" className="mb-3 flex flex-col gap-2 text-sm">
          <p className="font-semibold text-danger">
            The location or position names could not be loaded. IDs are shown instead.
          </p>
          <button
            type="button"
            onClick={reloadNames}
            className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
          >
            Try again
          </button>
        </div>
      )}
      <EmployeeProfileView
        employee={employee.state.data}
        person={person.state.status === 'ready' ? person.state.data : undefined}
        personState={personStatus}
        onRetryPerson={person.reload}
        locations={namedMap(locations.state.status === 'ready' ? locations.state.data : undefined)}
        positions={namedMap(positions.state.status === 'ready' ? positions.state.data : undefined)}
        onBack={onBack}
      />
    </>
  );
}

/**
 * FS-39 PR 1: People (MOD-002). Employee list with search and filters on the loaded pages (plan
 * L(e) A) and the employee profile. Read only here; the actions come in the next PRs. No personal
 * value is put in the URL or in storage: the open profile is held in component state by id.
 */
export function PeopleScreen({
  capabilities,
}: {
  capabilities: readonly Capability[] | undefined;
}) {
  void capabilities;
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS);
  const employees = usePaged((cursor) => peopleApi.employees(cursor), 'employees');
  const persons = usePaged((cursor) => peopleApi.persons(cursor), 'persons');
  const locations = useLoad(() => peopleApi.locations(), 'people-locations');
  const locationRows = locations.state.status === 'ready' ? locations.state.data : [];
  const positions = useLoad(() => peopleApi.positions(), 'people-positions');
  const namesFailed = locations.state.status === 'error' || positions.state.status === 'error';
  const reloadNames = () => {
    if (locations.state.status === 'error') locations.reload();
    if (positions.state.status === 'error') positions.reload();
  };
  const personMap = useMemo(
    () => indexById(persons.state.status === 'ready' ? persons.state.data : []),
    [persons.state],
  );
  const personsNext = persons.state.status === 'ready' ? persons.state.nextCursor : undefined;
  const employeesNext = employees.state.status === 'ready' ? employees.state.nextCursor : undefined;
  const unjoined =
    employees.state.status === 'ready' &&
    needsMorePersons(employees.state.data, personMap, personsNext);
  const personsMore = persons.more;
  // Names come from the persons list: keep loading persons until every loaded employee is joined.
  useEffect(() => {
    if (unjoined && personsNext !== undefined && !persons.loadingMore && !persons.moreFailed) {
      personsMore();
    }
  }, [unjoined, personsNext, persons.loadingMore, persons.moreFailed, personsMore]);
  // Back to the list: focus returns to the row that was opened.
  const lastOpened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (openId !== undefined) {
      lastOpened.current = openId;
      return;
    }
    if (lastOpened.current === undefined) return;
    const buttons = document.querySelectorAll<HTMLElement>(
      `[data-employee-id="${CSS.escape(lastOpened.current)}"]`,
    );
    const visible = Array.from(buttons).find((button) => button.offsetParent !== null);
    (visible ?? buttons[0])?.focus();
  }, [openId]);
  if (openId !== undefined) {
    return (
      <section aria-labelledby="page-title" className="flex flex-col gap-3">
        <h1 id="page-title" className={TITLE_CLASS}>
          People
        </h1>
        <ProfileScreen
          id={openId}
          onBack={() => {
            setOpenId(undefined);
          }}
        />
      </section>
    );
  }
  const loadMore = () => {
    if (employeesNext !== undefined) employees.more();
    if (personsNext !== undefined) persons.more();
  };
  return (
    <ScreenFrame
      title="People"
      note="Employees and their person records. Search and filters work on the records loaded so far."
      state={employees.state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no employees to show."
      onRetry={employees.reload}
    >
      {(rows, nextCursor) => (
        <div className="flex flex-col gap-3">
          {persons.state.status === 'error' && (
            <div role="alert" className="flex flex-col gap-2 text-sm">
              <p className="font-semibold text-danger">
                The person names could not be loaded. HR numbers are shown instead.
              </p>
              <button
                type="button"
                onClick={persons.reload}
                className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
              >
                Try again
              </button>
            </div>
          )}
          {namesFailed && (
            <div role="alert" className="flex flex-col gap-2 text-sm">
              <p className="font-semibold text-danger">
                The location or position names could not be loaded. IDs are shown instead.
              </p>
              <button
                type="button"
                onClick={reloadNames}
                className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
              >
                Try again
              </button>
            </div>
          )}
          <ListFilterBar filters={filters} locations={locationRows} onChange={setFilters} />
          <EmployeeListView
            employees={rows}
            persons={personMap}
            locations={indexById(locationRows)}
            filters={filters}
            nextCursor={nextCursor ?? personsNext}
            moreFailed={employees.moreFailed || persons.moreFailed}
            loadingMore={employees.loadingMore || persons.loadingMore}
            onOpen={setOpenId}
            onMore={loadMore}
          />
        </div>
      )}
    </ScreenFrame>
  );
}
