import { useCallback, useState, type ReactNode } from 'react';
import { authApi, type ApiError, type ApiResult, type Capability } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import { FailedState, LoadMore, ScreenFrame, TITLE_CLASS } from '../admin/ScreenFrame';
import { formatStamp } from '../admin/format';
import { usePaged } from '../admin/paging';
import { useLoad, type LoadState } from '../admin/useLoad';
import { canSee } from '../shell/capabilities';
import {
  actionsFor,
  importsApi,
  KIND_OPTIONS,
  kindText,
  mayDecideKind,
  statusText,
  type Batch,
  type BatchDetail,
  type ImportRow,
  type TemporaryPassword,
} from './client';
import { actionErrorText } from './errorText';
import { ReconciliationBlock } from './ReconciliationBlock';
import { RowTable } from './RowTable';
import { TemporaryPasswords } from './TemporaryPasswords';

export const IMPORT_PERM = 'PERM-044';
const BTN = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
const BTN_PRIMARY = `${BTN} bg-brand text-white border-transparent`;

// ------------------------------------------------------------------------------------------- batch list

export function BatchListView({
  state,
  canStart,
  onOpen,
  onMore,
  loadingMore,
  moreFailed,
  onRetry,
  onStart,
  starting,
  startError,
}: {
  state: LoadState<Batch[]>;
  canStart: boolean;
  onOpen: (id: string) => void;
  onMore: () => void;
  loadingMore: boolean;
  moreFailed: boolean;
  onRetry?: () => void;
  onStart: (kind: string) => void;
  starting: boolean;
  startError?: string;
}) {
  const [kind, setKind] = useState(KIND_OPTIONS[0]!.value);
  return (
    <ScreenFrame
      title="Imports"
      note="Upload a CSV file, review every row, then submit, verify and commit. Nothing is saved until the commit."
      state={state}
      isEmpty={(rows) => rows.length === 0 && !canStart}
      emptyText="There are no imports to show."
      onRetry={onRetry}
    >
      {(rows, next) => (
        <>
          {canStart && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                onStart(kind);
              }}
            >
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Kind of import
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                  }}
                  className="min-h-touch rounded-lg border border-input-line bg-surface px-3"
                >
                  {KIND_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={starting} className={BTN_PRIMARY}>
                New import
              </button>
              {startError && (
                <p role="alert" className="w-full text-sm font-semibold text-danger">
                  {startError}
                </p>
              )}
            </form>
          )}
          {rows.length === 0 ? (
            <p className="text-sm text-ink-secondary">There are no imports yet.</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Imports">
              {rows.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-card-line bg-surface p-3"
                >
                  <div className="flex min-w-0 flex-col text-sm">
                    <span className="font-bold">
                      {b.id} · {kindText(b.kind)}
                    </span>
                    <span className="break-all text-ink-secondary">
                      {b.file_name ?? 'No file yet'} · {b.row_count} rows · {statusText(b.status)} ·{' '}
                      {formatStamp(b.updated_at)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onOpen(b.id);
                    }}
                    aria-label={`Open import ${b.id}`}
                    className={BTN}
                  >
                    Open
                  </button>
                </li>
              ))}
            </ul>
          )}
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
  );
}

// ---------------------------------------------------------------------------------------- batch detail

const COUNT_LABELS: [keyof BatchDetail['report']['counts'], string][] = [
  ['pending', 'Pending'],
  ['valid', 'Valid'],
  ['invalid', 'Invalid'],
  ['already_imported', 'Already imported'],
  ['skipped', 'Skipped'],
  ['committed', 'Committed'],
];

/** A review row: an ambiguous match (D006) a person decides, as opposed to a plain rejection. */
const isReviewRow = (r: { errors: readonly { field: string; code: string }[] }): boolean =>
  r.errors.some(
    (e) =>
      e.code === 'POSSIBLE_DUPLICATE' || (e.code === 'DUPLICATE' && e.field === 'hr_employee_no'),
  );

export function ReportView({ batch }: { batch: BatchDetail }) {
  const { counts, summary, reconciliation } = batch.report;
  const duplicates = batch.report.rejected.filter(isReviewRow);
  const rejected = batch.report.rejected.filter((r) => !isReviewRow(r));
  const line = (r: (typeof rejected)[number]) => (
    <li key={r.row_no}>
      Row {r.row_no}: {r.errors.map((e) => `${e.field} ${e.code}`).join(', ')}
    </li>
  );
  return (
    <section aria-labelledby="report-title" className="flex flex-col gap-2">
      <h2 id="report-title" className="text-lg font-extrabold">
        Review report
      </h2>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {COUNT_LABELS.map(([key, label]) => (
          <div key={key} className="rounded-lg border border-card-line bg-surface p-2 text-sm">
            <dt className="text-ink-secondary">{label}</dt>
            <dd className="text-lg font-extrabold">{counts[key]}</dd>
          </div>
        ))}
      </dl>
      {summary && (
        <p className="break-words text-sm text-ink-secondary">
          New {summary.new} · Unchanged {summary.unchanged} · Rejected {summary.rejected} · Skipped{' '}
          {summary.skipped} · Checksum {summary.checksum}
        </p>
      )}
      {rejected.length === 0 ? (
        <p className="text-sm text-ink-secondary">No rejected rows.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm" aria-label="Rejected rows">
          {rejected.map(line)}
        </ul>
      )}
      {duplicates.length > 0 && (
        <>
          <h3 className="text-base font-bold">Possible duplicates</h3>
          <p className="text-sm text-ink-secondary">
            These rows are never written. Check each one against the existing record, then fix or
            skip it.
          </p>
          <ul className="flex flex-col gap-1 text-sm" aria-label="Possible duplicates">
            {duplicates.map(line)}
          </ul>
        </>
      )}
      {reconciliation && <ReconciliationBlock reconciliation={reconciliation} />}
    </section>
  );
}

/** True when the person uploaded or submitted the batch. */
export function isParty(
  batch: Pick<Batch, 'uploaded_by' | 'submitted_by'>,
  userId: string | undefined,
): boolean {
  return userId !== undefined && (batch.uploaded_by === userId || batch.submitted_by === userId);
}

export function BatchActionsBar({
  batch,
  hasPerm,
  userId,
  mayDecide = true,
  busy,
  error,
  stale,
  onReload,
  onAction,
  onUpload,
  onReject,
}: {
  batch: BatchDetail;
  hasPerm: boolean;
  /** The signed-in person: the uploader and the submitter cannot verify, commit or reject (RULE-010). */
  userId?: string;
  /** From /me: kind, role_code and flags.execom_officer (mayDecideKind). The API checks again. */
  mayDecide?: boolean;
  busy: boolean;
  error?: string;
  /** True after a conflict: the batch on the screen is out of date. */
  stale?: boolean;
  onReload?: () => void;
  onAction: (action: 'validate' | 'submit' | 'verify' | 'commit') => void;
  onUpload: (name: string, csv: string) => void;
  onReject: (reason: string) => void;
}) {
  const a = actionsFor(batch, batch.report.can_submit, hasPerm, isParty(batch, userId), mayDecide);
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [fileError, setFileError] = useState<string | undefined>(undefined);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {a.upload && (
          <label
            className={`${BTN} inline-flex cursor-pointer items-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand`}
          >
            Choose CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setFileError(undefined);
                file
                  .text()
                  .then((text) => {
                    onUpload(file.name, text);
                  })
                  .catch(() => {
                    setFileError('The file could not be read.');
                  });
              }}
            />
          </label>
        )}
        {a.validate && (
          <button
            type="button"
            disabled={busy || batch.row_count === 0}
            onClick={() => {
              onAction('validate');
            }}
            className={BTN}
          >
            Run dry run
          </button>
        )}
        {a.submit && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAction('submit');
            }}
            className={BTN_PRIMARY}
          >
            Submit for verification
          </button>
        )}
        {a.verify && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAction('verify');
            }}
            className={BTN_PRIMARY}
          >
            Verify
          </button>
        )}
        {a.commit && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAction('commit');
            }}
            className={BTN_PRIMARY}
          >
            Commit
          </button>
        )}
        {a.reject && !rejecting && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRejecting(true);
            }}
            className={BTN}
          >
            Reject import
          </button>
        )}
      </div>
      {a.reject && rejecting && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim() === '') return;
            onReject(reason.trim());
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Reason for rejecting
            <textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
              rows={2}
              maxLength={500}
              className="rounded-lg border border-input-line bg-surface p-2"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || reason.trim() === ''} className={BTN_PRIMARY}>
              Confirm reject
            </button>
            <button
              type="button"
              onClick={() => {
                setRejecting(false);
              }}
              className={BTN}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {(error ?? fileError) && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error ?? fileError}
        </p>
      )}
      {stale && onReload && (
        <button type="button" disabled={busy} onClick={onReload} className={BTN}>
          Reload
        </button>
      )}
    </div>
  );
}

export function BatchDetailView({
  batch,
  hasPerm,
  onBack,
  onChanged,
  rowsSlot,
}: {
  batch: BatchDetail;
  hasPerm: boolean;
  onBack: () => void;
  onChanged: (next: BatchDetail) => void;
  rowsSlot: (editable: boolean) => ReactNode;
}) {
  const { reportError, refreshAccess, state } = useAuth();
  const userId = state.status === 'signed-in' ? state.user.user_id : undefined;
  // /me states the role and FLAG-001 (the session state keeps neither flags): until it answers, the decide buttons stay hidden.
  const me = useLoad(() => authApi.me(), 'imports-me');
  const mayDecide =
    me.state.status === 'ready' &&
    mayDecideKind(batch.kind, me.state.data.user.role_code, me.state.data.flags?.execom_officer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [stale, setStale] = useState(false);
  // The one-time passwords of a TDD team commit: component state only, gone on dismiss or when the screen closes.
  const [passwords, setPasswords] = useState<readonly TemporaryPassword[] | undefined>(undefined);
  const run = useCallback(
    async (
      call: () => Promise<ApiResult<BatchDetail & { temporary_passwords?: TemporaryPassword[] }>>,
    ) => {
      setBusy(true);
      setError(undefined);
      const result = await call();
      setBusy(false);
      if (result.ok) {
        setStale(false);
        const { temporary_passwords: issued, ...next } = result.data;
        if (issued && issued.length > 0) setPasswords(issued);
        onChanged(next);
        return;
      }
      reportError(result.error);
      if (result.error.status === 403) void refreshAccess();
      setStale(
        result.error.code !== 'BLOCKED_BY_RULE' &&
          (result.error.code === 'CONFLICT' || result.error.status === 409),
      );
      setError(actionErrorText(result.error));
    },
    [onChanged, reportError, refreshAccess],
  );
  const a = actionsFor(batch, batch.report.can_submit, hasPerm, isParty(batch, userId), mayDecide);
  const meFailed = me.state.status === 'error';
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className={BTN}>
        Back to imports
      </button>
      <div className="flex flex-col gap-1">
        <h1 id="page-title" className={TITLE_CLASS}>
          Import {batch.id}
        </h1>
        <p className="text-sm text-ink-secondary">
          {kindText(batch.kind)} · {statusText(batch.status)} · {batch.file_name ?? 'No file yet'} ·{' '}
          {batch.row_count} rows
        </p>
        {batch.reject_reason && (
          <p className="text-sm font-semibold text-danger">Rejected: {batch.reject_reason}</p>
        )}
      </div>
      {meFailed && (
        <div role="alert" className="flex flex-col gap-2 text-sm font-semibold text-danger">
          <p>
            Your access could not be checked, so the verify, commit and reject buttons are hidden.
          </p>
          <button type="button" onClick={me.reload} className={BTN}>
            Try again
          </button>
        </div>
      )}
      <BatchActionsBar
        batch={batch}
        hasPerm={hasPerm}
        userId={userId}
        mayDecide={mayDecide}
        busy={busy}
        error={error}
        stale={stale}
        onReload={() => void run(() => importsApi.get(batch.id))}
        onAction={(action) =>
          void run(() =>
            action === 'validate'
              ? importsApi.validate(batch.id)
              : importsApi.step(batch.id, action, batch.row_version),
          )
        }
        onUpload={(name, csv) => void run(() => importsApi.upload(batch.id, name, csv))}
        onReject={(reason) =>
          void run(() => importsApi.reject(batch.id, batch.row_version, reason))
        }
      />
      {passwords && (
        <TemporaryPasswords
          passwords={passwords}
          onDismiss={() => {
            setPasswords(undefined);
          }}
        />
      )}
      <ReportView batch={batch} />
      {rowsSlot(a.editRows)}
    </section>
  );
}

// ------------------------------------------------------------------------------------------- the screen

export function ImportsScreen({
  capabilities,
}: {
  capabilities: readonly Capability[] | undefined;
}) {
  const { reportError, refreshAccess } = useAuth();
  const hasPerm = canSee(capabilities, IMPORT_PERM);
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  return openId === undefined ? (
    <ListPane
      hasPerm={hasPerm}
      onOpen={setOpenId}
      reportError={reportError}
      refreshAccess={refreshAccess}
    />
  ) : (
    <DetailPane
      key={openId}
      id={openId}
      hasPerm={hasPerm}
      onBack={() => {
        setOpenId(undefined);
      }}
    />
  );
}

function ListPane({
  hasPerm,
  onOpen,
  reportError,
  refreshAccess,
}: {
  hasPerm: boolean;
  onOpen: (id: string) => void;
  reportError: (e: ApiError) => void;
  refreshAccess: () => Promise<unknown>;
}) {
  const paged = usePaged((cursor) => importsApi.list(cursor), 'imports');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | undefined>(undefined);
  return (
    <BatchListView
      state={paged.state}
      canStart={hasPerm}
      onOpen={onOpen}
      onMore={paged.more}
      loadingMore={paged.loadingMore}
      moreFailed={paged.moreFailed}
      onRetry={paged.reload}
      starting={starting}
      startError={startError}
      onStart={(kind) => {
        setStarting(true);
        setStartError(undefined);
        void importsApi.start(kind).then((result) => {
          setStarting(false);
          if (result.ok) {
            onOpen(result.data.id);
            return;
          }
          reportError(result.error);
          if (result.error.status === 403) void refreshAccess();
          setStartError(actionErrorText(result.error));
        });
      }}
    />
  );
}

function DetailPane({ id, hasPerm, onBack }: { id: string; hasPerm: boolean; onBack: () => void }) {
  const { reportError } = useAuth();
  const { state, reload } = useLoad(() => importsApi.get(id), `import-${id}`);
  const [override, setOverride] = useState<BatchDetail | undefined>(undefined);
  const [rowsTick, setRowsTick] = useState(0);
  if (state.status === 'loading')
    return (
      <p role="status" aria-live="polite" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  if (state.status === 'error')
    return (
      <div className="flex flex-col gap-3">
        <FailedState error={state.error} onRetry={reload} />
        <button type="button" onClick={onBack} className={BTN}>
          Back to imports
        </button>
      </div>
    );
  const batch = override ?? state.data;
  return (
    <BatchDetailView
      batch={batch}
      hasPerm={hasPerm}
      onBack={onBack}
      onChanged={(next) => {
        setOverride(next);
        setRowsTick((n) => n + 1);
      }}
      rowsSlot={(editable) => (
        <RowTable
          key={`${batch.id}-${rowsTick}`}
          batchId={batch.id}
          editable={editable && hasPerm}
          onRowChanged={() => {
            // The report counts moved: read the batch again without leaving the screen.
            void importsApi.get(batch.id).then((result) => {
              if (result.ok) setOverride(result.data);
              else reportError(result.error);
            });
          }}
        />
      )}
    />
  );
}

export type { ImportRow };
