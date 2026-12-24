import { useState } from 'react';
import { FailedState, LoadMore } from '../admin/ScreenFrame';
import { usePaged } from '../admin/paging';
import { useAuth } from '../auth/useAuth';
import { actionErrorText } from './errorText';
import { importsApi, statusText, type ImportRow } from './client';

const BTN = 'min-h-touch w-fit rounded-lg border border-input-line px-3 text-sm font-semibold';
const FILTERS: [string, string][] = [
  ['', 'All rows'],
  ['invalid', 'Invalid'],
  ['valid', 'Valid'],
  ['already_imported', 'Already imported'],
  ['skipped', 'Skipped'],
];

/** The row editor: one text field per column; saves a fix, or skips the row. Row values stay in this form only. */
export function RowEditor({
  row,
  busy,
  error,
  onReload,
  onFix,
  onSkip,
  onCancel,
}: {
  row: ImportRow;
  busy: boolean;
  error?: string;
  /** Set after a conflict: reads the row and the batch again. */
  onReload?: () => void;
  onFix: (values: Record<string, string>) => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({ ...row.values });
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-card-line bg-surface p-3"
      aria-label={`Edit row ${row.row_no}`}
      onSubmit={(event) => {
        event.preventDefault();
        onFix(values);
      }}
    >
      {Object.keys(row.values).map((column) => (
        <label key={column} className="flex flex-col gap-1 text-sm font-semibold">
          {column}
          <input
            value={values[column] ?? ''}
            onChange={(e) => {
              setValues((v) => ({ ...v, [column]: e.target.value }));
            }}
            className="min-h-touch rounded-lg border border-input-line bg-surface px-3 font-normal"
          />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={BTN}>
          Save fix
        </button>
        <button type="button" disabled={busy} onClick={onSkip} className={BTN}>
          Skip row
        </button>
        <button type="button" onClick={onCancel} className={BTN}>
          Cancel
        </button>
        {onReload && (
          <button type="button" onClick={onReload} className={BTN}>
            Reload
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

export function RowTable({
  batchId,
  editable,
  onRowChanged,
}: {
  batchId: string;
  editable: boolean;
  onRowChanged: () => void;
}) {
  const [filter, setFilter] = useState('');
  const paged = usePaged((cursor) => importsApi.rows(batchId, filter, cursor), `rows-${filter}`);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [stale, setStale] = useState(false);
  const { reportError, refreshAccess } = useAuth();

  const save = async (
    row: ImportRow,
    decision: 'fix' | 'skip',
    values?: Record<string, string>,
  ) => {
    setBusy(true);
    setError(undefined);
    const result = await importsApi.patchRow(batchId, row.id, {
      row_version: row.row_version,
      decision,
      ...(values ? { values } : {}),
    });
    setBusy(false);
    if (result.ok) {
      setStale(false);
      setEditing(undefined);
      paged.reload();
      onRowChanged();
      return;
    }
    reportError(result.error);
    if (result.error.status === 403) void refreshAccess();
    setStale(result.error.code === 'CONFLICT' || result.error.status === 409);
    setError(actionErrorText(result.error));
  };
  const reload = () => {
    setStale(false);
    setError(undefined);
    setEditing(undefined);
    paged.reload();
    onRowChanged();
  };

  let body;
  if (paged.state.status === 'loading')
    body = (
      <p role="status" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  else if (paged.state.status === 'error')
    body = <FailedState error={paged.state.error} onRetry={paged.reload} />;
  else if (paged.state.data.length === 0)
    body = <p className="text-sm text-ink-secondary">There are no rows to show.</p>;
  else {
    const rows = paged.state.data;
    body = (
      <>
        <ul className="flex flex-col gap-2" aria-label="Rows">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-col gap-2 rounded-lg border border-card-line bg-surface p-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">
                  Row {row.row_no} · {statusText(row.row_status)}
                </span>
                {editable && editing !== row.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(undefined);
                      setEditing(row.id);
                    }}
                    aria-label={`Fix or skip row ${row.row_no}`}
                    className={BTN}
                  >
                    Fix or skip
                  </button>
                )}
              </div>
              <p className="break-words text-ink-secondary">
                {Object.entries(row.values)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ')}
              </p>
              {row.errors.length > 0 && (
                <p className="font-semibold text-danger">
                  {row.errors.map((e) => `${e.field} ${e.code}`).join(', ')}
                </p>
              )}
              {editing === row.id && (
                <RowEditor
                  row={row}
                  busy={busy}
                  error={error}
                  onReload={stale ? reload : undefined}
                  onFix={(values) => void save(row, 'fix', values)}
                  onSkip={() => void save(row, 'skip')}
                  onCancel={() => {
                    setStale(false);
                    setError(undefined);
                    setEditing(undefined);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        {paged.moreFailed && (
          <p role="alert" className="text-sm font-semibold text-danger">
            The next page could not be loaded. Try again.
          </p>
        )}
        {paged.loadingMore ? (
          <p role="status" className="text-sm text-ink-muted">
            Loading
          </p>
        ) : (
          <LoadMore nextCursor={paged.state.nextCursor} onMore={paged.more} />
        )}
      </>
    );
  }
  return (
    <section aria-labelledby="rows-title" className="flex flex-col gap-2">
      <h2 id="rows-title" className="text-lg font-extrabold">
        Rows
      </h2>
      <label className="flex flex-col gap-1 text-sm font-semibold sm:w-60">
        Show
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
          }}
          className="min-h-touch rounded-lg border border-input-line bg-surface px-3"
        >
          {FILTERS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {body}
    </section>
  );
}
