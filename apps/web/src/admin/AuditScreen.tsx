import { useState, type FormEvent } from 'react';
import { adminApi, type AuditFilters, type AuditRow } from './client';
import { formatStamp } from './format';
import { usePaged } from './paging';
import { DataTable, LoadMore, ScreenFrame } from './ScreenFrame';
import type { LoadState } from './useLoad';

const FIELDS: { name: keyof AuditFilters; label: string; type?: string }[] = [
  { name: 'user_id', label: 'User ID' },
  { name: 'entity', label: 'Entity' },
  { name: 'record_id', label: 'Record ID' },
  { name: 'action', label: 'Action' },
  { name: 'from', label: 'From (yyyy-mm-dd)' },
  { name: 'to', label: 'To (yyyy-mm-dd)' },
];

const INPUT = 'min-h-touch w-full rounded-lg border border-input-line bg-surface px-3 text-sm';

export function AuditFilterForm({
  value,
  onApply,
}: {
  value: AuditFilters;
  onApply: (filters: AuditFilters) => void;
}) {
  const [draft, setDraft] = useState<AuditFilters>(value);
  function submit(event: FormEvent) {
    event.preventDefault();
    onApply(draft);
  }
  return (
    <form
      onSubmit={submit}
      aria-label="Audit filters"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {FIELDS.map(({ name, label }) => (
        <label key={name} className="flex flex-col gap-1 text-sm font-semibold">
          {label}
          <input
            className={INPUT}
            name={name}
            value={draft[name] ?? ''}
            onChange={(event) => {
              setDraft({ ...draft, [name]: event.target.value });
            }}
          />
        </label>
      ))}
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
              columns={['When', 'Action', 'Entity', 'Record', 'Employee ID', 'Reason']}
              rows={rows.map((row) => [
                formatStamp(row.created_at),
                row.action,
                row.entity ?? '',
                row.record_id ?? '',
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
  const paged = usePaged((cursor) => adminApi.audit(filters, cursor), JSON.stringify(filters));
  return (
    <AuditView
      state={paged.state}
      onMore={paged.more}
      loadingMore={paged.loadingMore}
      moreFailed={paged.moreFailed}
      onRetry={paged.reload}
      filters={<AuditFilterForm value={filters} onApply={setFilters} />}
    />
  );
}
