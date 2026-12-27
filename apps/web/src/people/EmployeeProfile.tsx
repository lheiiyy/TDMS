import { useEffect, useRef, useState } from 'react';
import type { EmployeeDetail, NamedRow, PersonRow } from './client';
import { fullName, maskValue, nameOf } from './rules';
import { STATUS_TEXT } from './EmployeeList';

const BTN = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-line py-2 last:border-0 md:flex-row md:gap-4">
      <dt className="text-sm font-semibold text-ink-secondary md:w-48 md:shrink-0">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}

/** A personal value shown as the API returned it, masked until "Show" (a convenience, plan L(c)). */
export function SensitiveValue({ label, value }: { label: string; value: string | null }) {
  const [shown, setShown] = useState(false);
  const none = value === null || value === '';
  return (
    <Row label={label}>
      <span className="inline-flex flex-wrap items-center gap-2">
        <span data-testid={`value-${label}`}>{shown ? value : maskValue(value)}</span>
        {!none && (
          <button
            type="button"
            aria-pressed={shown}
            aria-label={`${shown ? 'Hide' : 'Show'} ${label}`}
            onClick={() => {
              setShown(!shown);
            }}
            className={BTN}
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </span>
    </Row>
  );
}

/** The employee profile: person, employment, assignments and status. Read only in PR 1. */
export function EmployeeProfileView({
  employee,
  person,
  locations,
  positions,
  personState,
  onRetryPerson,
  onBack,
  children,
}: {
  /** FS-39 PR 2: the action panels (open person, deactivation request, approvals), below the record. */
  children?: React.ReactNode;
  employee: EmployeeDetail;
  person: PersonRow | undefined;
  /** 'loading' while the person loads, 'error' when it failed (a retry is offered). */
  personState?: 'loading' | 'error' | 'ready';
  onRetryPerson?: () => void;
  locations: ReadonlyMap<string, NamedRow>;
  positions: ReadonlyMap<string, NamedRow>;
  onBack: () => void;
}) {
  const name = fullName(person) ?? employee.hr_employee_no;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Opening a profile moves focus to its heading, so a keyboard or screen reader user lands on it.
    heading.current?.focus();
  }, []);
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className={BTN}>
        Back to the list
      </button>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-extrabold outline-none">
        {name}
      </h2>
      <section aria-labelledby="profile-person" className="flex flex-col gap-1">
        <h3 id="profile-person" className="font-bold">
          Person
        </h3>
        {person ? (
          <dl>
            <Row label="Name">{name}</Row>
            <SensitiveValue label="Mobile" value={person.mobile} />
            <SensitiveValue label="Birth date" value={person.birth_date} />
            <Row label="Person record">{person.is_active ? 'Active' : 'Not active'}</Row>
          </dl>
        ) : personState === 'loading' ? (
          <p role="status" className="text-sm text-ink-muted">
            Loading the person record
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-sm text-ink-secondary">
              The person record could not be shown.
            </p>
            {onRetryPerson && (
              <button type="button" onClick={onRetryPerson} className={BTN}>
                Try again
              </button>
            )}
          </div>
        )}
      </section>
      <section aria-labelledby="profile-employment" className="flex flex-col gap-1">
        <h3 id="profile-employment" className="font-bold">
          Employment
        </h3>
        <dl>
          <SensitiveValue label="HR number" value={employee.hr_employee_no} />
          <Row label="Status">{STATUS_TEXT[employee.status]}</Row>
          <Row label="Location">{nameOf(locations, employee.location_id)}</Row>
          <Row label="Position">{nameOf(positions, employee.position_id)}</Row>
          <Row label="Employment type">{employee.employment_type ?? 'Not recorded'}</Row>
          <Row label="Agency">{employee.agency_name ?? 'Not recorded'}</Row>
          <Row label="Date hired">{employee.date_hired ?? 'Not recorded'}</Row>
          <Row label="Regularization date">{employee.regularization_date ?? 'Not recorded'}</Row>
          <Row label="Date separated">{employee.date_separated ?? 'Not recorded'}</Row>
        </dl>
      </section>
      <section aria-labelledby="profile-assignments" className="flex flex-col gap-1">
        <h3 id="profile-assignments" className="font-bold">
          Assignments
        </h3>
        {employee.assignments.length === 0 ? (
          <p className="text-sm text-ink-secondary">No assignment is recorded.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {employee.assignments.map((a) => (
              <li key={a.id} className="rounded-lg border border-card-line bg-surface p-3 text-sm">
                <span className="block font-semibold">
                  {nameOf(locations, a.location_id)} · {nameOf(positions, a.position_id)}
                </span>
                <span className="block text-ink-secondary">
                  From {a.effective_from} {a.effective_to ? `to ${a.effective_to}` : '(current)'}
                </span>
                {a.reason && <span className="block text-ink-secondary">{a.reason}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {children}
      <p className="text-xs text-ink-muted">Record version {employee.row_version}.</p>
    </div>
  );
}
