import { useEffect, useMemo, useRef, useState } from 'react';
import type { Capability } from '../auth/client';
import { FailedState, ScreenFrame, TITLE_CLASS } from '../admin/ScreenFrame';
import { usePaged } from '../admin/paging';
import { useLoad } from '../admin/useLoad';
import { canSee } from '../shell/capabilities';
import { peopleApi, type EmployeeDetail, type NamedRow } from './client';
import { DeactivationQueue, DeactivationRequest, EmployeeApprovals } from './Deactivation';
import { PersonForm } from './PersonForm';
import { PersonView } from './PersonView';
import { BTN } from './ui';
import { EmployeeListView, ListFilterBar } from './EmployeeList';
import { EmployeeProfileView } from './EmployeeProfile';
import { indexById, needsMorePersons, NO_FILTERS, WRITE_PERM, type ListFilters } from './rules';

function namedMap(rows: readonly NamedRow[] | undefined): ReadonlyMap<string, NamedRow> {
  return indexById(rows ?? []);
}

/** The action panels under a profile. A hidden panel is a convenience only: the API refuses everyone else. */
function ProfileActions({
  employee,
  capabilities,
  onOpenPerson,
}: {
  employee: EmployeeDetail;
  capabilities: readonly Capability[] | undefined;
  onOpenPerson: (personId: string) => void;
}) {
  return (
    <section aria-labelledby="profile-actions" className="flex flex-col gap-3">
      <h3 id="profile-actions" className="font-bold">
        Actions and requests
      </h3>
      <button
        type="button"
        className={BTN}
        onClick={() => {
          onOpenPerson(employee.person_id);
        }}
      >
        Open the person record
      </button>
      {canSee(capabilities, WRITE_PERM.deactivation) && employee.status === 'active' && (
        <DeactivationRequest
          subjectType="employee"
          subjectId={employee.id}
          subjectLabel={`Employee ${employee.hr_employee_no}`}
        />
      )}
      {canSee(capabilities, WRITE_PERM.approvals) && <EmployeeApprovals employeeId={employee.id} />}
    </section>
  );
}

/** The employee profile screen: loads one employee, its person and the names it shows. */
function ProfileScreen({
  id,
  capabilities,
  onBack,
  onOpenPerson,
}: {
  id: string;
  capabilities: readonly Capability[] | undefined;
  onBack: () => void;
  onOpenPerson: (personId: string) => void;
}) {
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
      >
        <ProfileActions
          employee={employee.state.data}
          capabilities={capabilities}
          onOpenPerson={onOpenPerson}
        />
      </EmployeeProfileView>
    </>
  );
}

function PeopleTabs({
  tab,
  showQueue,
  onTab,
}: {
  tab: 'employees' | 'deactivations';
  showQueue: boolean;
  onTab: (tab: 'employees' | 'deactivations') => void;
}) {
  if (!showQueue) return null;
  return (
    <div role="group" aria-label="People sections" className="flex flex-wrap gap-2">
      {(['employees', 'deactivations'] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={tab === t}
          onClick={() => {
            onTab(t);
          }}
          className={`${BTN} ${tab === t ? 'bg-accent text-on-accent' : ''}`}
        >
          {t === 'employees' ? 'Employees' : 'Deactivations'}
        </button>
      ))}
    </div>
  );
}

/**
 * FS-39: People (MOD-002). Employee list with search and filters on the loaded pages (plan
 * L(e) A) and the employee profile; PR 2 adds the person form with the match prompt, merge and the
 * deactivation screens. No personal
 * value is put in the URL or in storage: the open profile is held in component state by id.
 */
export function PeopleScreen({
  capabilities,
}: {
  capabilities: readonly Capability[] | undefined;
}) {
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const [personId, setPersonId] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<'employees' | 'deactivations'>('employees');
  const mayCreate = canSee(capabilities, WRITE_PERM.person);
  const mayQueue =
    canSee(capabilities, WRITE_PERM.approvals) || canSee(capabilities, WRITE_PERM.deactivation);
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
  const frame = (body: React.ReactNode) => (
    <section aria-labelledby="page-title" className="flex flex-col gap-3">
      <h1 id="page-title" className={TITLE_CLASS}>
        People
      </h1>
      {body}
    </section>
  );
  if (creating) {
    return frame(
      <PersonForm
        onCancel={() => {
          setCreating(false);
        }}
        onSaved={(saved) => {
          setCreating(false);
          setPersonId(saved.id);
          employees.reload();
          persons.reload();
        }}
        onOpenPerson={(id) => {
          setCreating(false);
          setPersonId(id);
        }}
      />,
    );
  }
  if (personId !== undefined) {
    return frame(
      <PersonView
        // One instance per person: an open edit form or merge never carries over to another record.
        key={personId}
        id={personId}
        capabilities={capabilities}
        onBack={() => {
          setPersonId(undefined);
        }}
        onOpenPerson={setPersonId}
        onChanged={() => {
          persons.reload();
          employees.reload();
        }}
      />,
    );
  }
  if (openId !== undefined) {
    return frame(
      <ProfileScreen
        id={openId}
        capabilities={capabilities}
        onOpenPerson={setPersonId}
        onBack={() => {
          setOpenId(undefined);
        }}
      />,
    );
  }
  if (tab === 'deactivations' && mayQueue) {
    return frame(
      <>
        <PeopleTabs tab={tab} showQueue onTab={setTab} />
        <DeactivationQueue canRequest={canSee(capabilities, WRITE_PERM.deactivation)} />
      </>,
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
          <PeopleTabs tab={tab} showQueue={mayQueue} onTab={setTab} />
          {mayCreate && (
            <button
              type="button"
              className={BTN}
              onClick={() => {
                setCreating(true);
              }}
            >
              New person
            </button>
          )}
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
