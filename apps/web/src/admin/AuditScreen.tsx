import { useState, type FormEvent } from 'react';
import {
  AUDIT_FILTER_NAMES,
  auditErrorsFromApi,
  auditQuery,
  type AuditFilterErrors,
} from './auditFilters';
import { adminApi, type AuditFilters, type AuditRow } from './client';
import { formatStamp } from './format';
import { usePaged } from './paging';
import { DataTable, LoadMore, ScreenFrame } from './ScreenFrame';
import type { LoadState } from './useLoad';

const LABELS: Record<keyof AuditFilters, string> = {
  user_id: 'User ID',
  entity: 'Entity',
  record_id: 'Record ID',
  action: 'Action',
  from: 'From (yyyy-mm-dd)',
  to: 'To (yyyy-mm-dd)',
};

const INPUT = 'min-h-touch w-full rounded-lg border bg-surface px-3 text-sm';

const inputId = (name: keyof AuditFilters) => `audit-${name}`;

/**
 * The filters as typed. Entries are checked before they are applied: a wrong one gets a message under
 * its field and the first one gets the focus, and nothing is sent. `refused` holds the fields the API
 * itself refused.
 */
export function AuditFilterForm({
  value,
  onApply,
  refused = {},
}: {
  value: AuditFilters;
  onApply: (filters: AuditFilters) => void;
  refused?: AuditFilterErrors;
}) {
  const [draft, setDraft] = useState<AuditFilters>(value);
  const [invalid, setInvalid] = useState<AuditFilterErrors>({});
  const errors: AuditFilterErrors = { ...refused, ...invalid };
  function submit(event: FormEvent) {
    event.preventDefault();
    const found = auditQuery(draft).errors;
    setInvalid(found);
    const first = AUDIT_FILTER_NAMES.find((name) => found[name] !== undefined);
    if (first === undefined) onApply(draft);
    else document.getElementById(inputId(first))?.focus();
  }
  return (
    <form
      onSubmit={submit}
      aria-label="Audit filters"
      noValidate
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {AUDIT_FILTER_NAMES.map((name) => {
        const id = inputId(name);
        const error = errors[name];
        return (
          <div key={name} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-sm font-semibold">
              {LABELS[name]}
            </label>
            <input
              id={id}
              className={`${INPUT} ${error === undefined ? 'border-input-line' : 'border-danger'}`}
              name={name}
              value={draft[name] ?? ''}
              aria-invalid={error === undefined ? undefined : true}
              aria-describedby={error === undefined ? undefined : `${id}-error`}
              onChange={(event) => {
                setDraft({ ...draft, [name]: event.target.value });
              }}
            />
            {error !== undefined && (
              <p id={`${id}-error`} className="text-[13px] font-semibold text-danger">
                {error}
              </p>
            )}
          </div>
        );
      })}
      <p className="text-sm text-ink-secondary sm:col-span-2 lg:col-span-3">
        Dates are whole days in Philippine time (UTC+08:00). The list shows times in UTC.
      </p>
      <div className="flex items-end gap-2">
        <button
          type="submit"
          className="min-h-touch rounded-lg bg-brand px-4 text-sm font-bold text-on-brand"
        >
          Apply filters
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft({});
            setInvalid({});
            onApply({});
          }}
          className="min-h-touch rounded-lg border border-input-line px-4 text-sm font-semibold"
        >
          Clear
        </button>
      </div>
    </form>
  );
}

export function AuditView({
  state,
  onMore,
  loadingMore,
  moreFailed,
  onRetry,
  filters,
}: {
  state: LoadState<AuditRow[]>;
  onMore: () => void;
  loadingMore: boolean;
  moreFailed: boolean;
  onRetry?: () => void;
  filters?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {filters}
      <ScreenFrame
        title="Audit log"
        note="Newest first. Old and new values are not shown here."
        state={state}
        isEmpty={(rows) => rows.length === 0}
        emptyText="No audit entries match these filters."
        onRetry={onRetry}
      >
        {(rows, next) => (
          <>
            <DataTable
              caption="Audit log"
              columns={['When', 'Action', 'Entity', 'Record', 'User ID', 'Employee ID', 'Reason']}
              rows={rows.map((row) => [
                formatStamp(row.created_at),
                row.action,
                row.entity ?? '',
                row.record_id ?? '',
                row.user_id ?? '',
                row.hr_employee_no ?? '',
                row.reason ?? '',
              ])}
            />
            {moreFailed && (
              <p role="alert" className="text-sm font-semibold text-danger">
                The next page could not be loaded. Try again.
              </p>
            )}
            {loadingMore ? (
              <p role="status" className="text-sm text-ink-muted">
                Loading
              </p>
            ) : (
              <LoadMore nextCursor={next} onMore={onMore} />
            )}
          </>
        )}
      </ScreenFrame>
    </div>
  );
}

export function AuditScreen() {
  const [filters, setFilters] = useState<AuditFilters>({});
  const paged = usePaged(
    (cursor) => adminApi.audit(auditQuery(filters).query, cursor),
    JSON.stringify(filters),
  );
  const refused =
    paged.state.status === 'error' ? auditErrorsFromApi(paged.state.error) : undefined;
  return (
    <AuditView
      state={paged.state}
      onMore={paged.more}
      loadingMore={paged.loadingMore}
      moreFailed={paged.moreFailed}
      onRetry={paged.reload}
      filters={<AuditFilterForm value={filters} onApply={setFilters} refused={refused} />}
    />
  );
}
