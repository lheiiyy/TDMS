// FS-30: the views of the master data list and form pattern. Pure: props in, markup out, so every
// state (loading, empty, error, permission-denied, conflict, validation errors) is tested without
// a browser. The stateful screen is MasterDataScreen.
import type { FormEvent, ReactNode } from 'react';
import type { ApiError } from '../auth/client';
import { formatStamp, statusText } from '../admin/format';
import { DataTable, FailedState, LoadMore, TITLE_CLASS } from '../admin/ScreenFrame';
import type { LoadState } from '../admin/useLoad';
import { TextField } from '../auth/fields';
import { fieldsFor } from './formRules';
import type { EntityConfig, FormErrors, FormValues, MasterRow, StatusFilter } from './types';

const BUTTON = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
const PRIMARY = 'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent';
const CARD = 'flex flex-col gap-3 rounded-lg border border-card-line bg-surface p-4';

export const CONFLICT_TEXT =
  'This record was changed by someone else. Reload to see the latest version, then try again.';
export const STATUS_LABELS: Record<StatusFilter, string> = {
  active: 'Active',
  inactive: 'Inactive',
  all: 'All',
};

/** The text of a failed write, from the code only. A VALIDATION error is shown by field instead. */
export function writeFailureText(error: ApiError): string {
  switch (error.code) {
    case 'CONFLICT':
      return CONFLICT_TEXT;
    case 'FORBIDDEN':
      return 'You are not allowed to do this. Ask a System Admin if you think you should be.';
    case 'NOT_FOUND':
      return 'This record no longer exists. Reload the list.';
    case 'VALIDATION':
      return 'Check the highlighted entries and try again.';
    default:
      if (error.code === 'NETWORK' || error.code === 'TIMEOUT' || error.code === 'BAD_RESPONSE')
        return 'The server could not be reached. Try again in a moment.';
      return 'Something went wrong. Try again.';
  }
}

/** The title, a notice line, the toolbar and the body of a master data screen. */
export function MasterFrame({
  config,
  denied,
  notice,
  toolbar,
  children,
}: {
  config: EntityConfig;
  denied: boolean;
  notice?: string;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-3">
      <h1 id="page-title" className={TITLE_CLASS}>
        {config.title}
      </h1>
      <p role="status" aria-live="polite" className="text-sm font-semibold text-success">
        {notice ?? ''}
      </p>
      {!denied && toolbar}
      {children}
    </section>
  );
}

export function Toolbar({
  config,
  status,
  onStatus,
  onNew,
}: {
  config: EntityConfig;
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
  onNew: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1">
        <label htmlFor="master-status" className="text-sm font-semibold text-ink-secondary">
          Show
        </label>
        <select
          id="master-status"
          value={status}
          onChange={(event) => {
            onStatus(event.target.value as StatusFilter);
          }}
          className="min-h-touch rounded-lg border border-input-line bg-surface px-3 text-base"
        >
          {(Object.keys(STATUS_LABELS) as StatusFilter[]).map((key) => (
            <option key={key} value={key}>
              {STATUS_LABELS[key]}
            </option>
          ))}
        </select>
      </div>
      {config.writable && (
        <button type="button" onClick={onNew} className={PRIMARY}>
          {`New ${config.singular}`}
        </button>
      )}
    </div>
  );
}

function cellText(value: unknown): string {
  return typeof value === 'string' && value !== '' ? value : 'None';
}

/** The list of one entity: loading, error (denied for a 403), empty, or the table with paging. */
export function MasterListView({
  config,
  state,
  onOpen,
  onMore,
  loadingMore,
  moreFailed,
  onRetry,
}: {
  config: EntityConfig;
  state: LoadState<MasterRow[]>;
  onOpen: (id: string) => void;
  onMore: () => void;
  loadingMore: boolean;
  moreFailed: boolean;
  onRetry?: () => void;
}) {
  if (state.status === 'loading') {
    return (
      <p role="status" aria-live="polite" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  }
  if (state.status === 'error') return <FailedState error={state.error} onRetry={onRetry} />;
  if (state.data.length === 0) {
    return (
      <p className="text-sm text-ink-secondary">{`There are no ${config.title.toLowerCase()} to show.`}</p>
    );
  }
  return (
    <>
      <DataTable
        caption={config.title}
        columns={[...config.columns.map((c) => c.label), 'Status', 'Last change', '']}
        rows={state.data.map((row) => [
          ...config.columns.map((c) => cellText(row[c.name])),
          statusText(row.status),
          formatStamp(row.updated_at),
          <button
            key="open"
            id={openButtonId(row.id)}
            type="button"
            onClick={() => {
              onOpen(row.id);
            }}
            aria-label={`Open ${cellText(row[config.nameField])}`}
            className={`${BUTTON} min-w-touch px-3`}
          >
            Open
          </button>,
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
        <LoadMore nextCursor={state.nextCursor} onMore={onMore} />
      )}
    </>
  );
}

/** The Open button of a row; it gets the focus back when the detail closes. */
export function openButtonId(id: string): string {
  return `open-${id}`;
}

/** The detail of one record, with the actions the screen allows (only when the entity is writable). */
export function MasterDetail({
  config,
  row,
  onEdit,
  onToggle,
  onClose,
}: {
  config: EntityConfig;
  row: MasterRow;
  onEdit: () => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const name = cellText(row[config.nameField]);
  const active = row.status === 'active';
  const rows: [string, string][] = [
    ...config.fields.map((f): [string, string] => [f.label, cellText(row[f.name])]),
    ['Status', statusText(row.status)],
    ['Last change', formatStamp(row.updated_at)],
    ['Changed by', cellText(row.updated_by_name)],
  ];
  return (
    <section aria-labelledby="master-detail-title" className={CARD}>
      <h2 id="master-detail-title" className="text-lg font-extrabold">
        {name}
      </h2>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[14rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-semibold text-ink-secondary">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {config.writable && (
          <>
            <button type="button" onClick={onEdit} className={BUTTON}>
              Edit
            </button>
            <button type="button" onClick={onToggle} className={BUTTON}>
              {active ? 'Deactivate' : 'Reactivate'}
            </button>
          </>
        )}
        <button type="button" onClick={onClose} className={BUTTON}>
          Close detail
        </button>
      </div>
    </section>
  );
}

/** The create and edit form: one column, labels above the fields, a message under each invalid field. */
export function MasterForm({
  config,
  mode,
  row,
  values,
  errors,
  failure,
  busy,
  onChange,
  onSubmit,
  onCancel,
  onReload,
}: {
  config: EntityConfig;
  mode: 'create' | 'edit';
  row?: MasterRow;
  values: FormValues;
  errors: FormErrors;
  /** The failed write, if any: a conflict shows the reload prompt, any other the fixed text. */
  failure?: ApiError;
  busy: boolean;
  onChange: (name: string, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const title = mode === 'create' ? `New ${config.singular}` : `Edit ${config.singular}`;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form aria-labelledby="master-form-title" onSubmit={submit} noValidate className={CARD}>
      <h2 id="master-form-title" className="text-lg font-extrabold">
        {title}
      </h2>
      {failure?.code === 'CONFLICT' ? (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-danger">{CONFLICT_TEXT}</p>
          <button type="button" onClick={onReload} className={BUTTON}>
            Reload
          </button>
        </div>
      ) : (
        (failure !== undefined || errors.$ !== undefined) && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {errors.$ ?? (failure ? writeFailureText(failure) : '')}
          </p>
        )
      )}
      {mode === 'edit' &&
        config.fields
          .filter((field) => field.createOnly === true)
          .map((field) => (
            <p key={field.name} className="text-sm">
              <span className="font-semibold text-ink-secondary">{`${field.label}: `}</span>
              {typeof row?.[field.name] === 'string' ? (row[field.name] as string) : 'None'}
            </p>
          ))}
      {fieldsFor(config, mode).map((field) => (
        <TextField
          key={field.name}
          id={`field-${field.name}`}
          label={field.required ? field.label : `${field.label} (optional)`}
          value={values[field.name] ?? ''}
          mono={field.upper === true}
          maxLength={field.max + 20}
          autoComplete="off"
          errors={errors[field.name] === undefined ? undefined : [errors[field.name]!]}
          describedBy={field.help === undefined ? undefined : `help-${field.name}`}
          onChange={(event) => {
            onChange(field.name, event.target.value);
          }}
        />
      ))}
      {fieldsFor(config, mode).map(
        (field) =>
          field.help !== undefined && (
            <p
              key={field.name}
              id={`help-${field.name}`}
              className="-mt-2 text-sm text-ink-secondary"
            >
              {field.help}
            </p>
          ),
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy ? 'Saving' : 'Save'}
        </button>
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The confirm step of a deactivate or a reactivate (plan L3: no reason field, the API takes none). */
export function ConfirmStep({
  config,
  row,
  busy,
  failure,
  onConfirm,
  onCancel,
  onReload,
}: {
  config: EntityConfig;
  row: MasterRow;
  busy: boolean;
  failure?: ApiError;
  onConfirm: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const deactivate = row.status === 'active';
  const name = cellText(row[config.nameField]);
  return (
    <section aria-labelledby="master-confirm-title" className={CARD}>
      <h2 id="master-confirm-title" className="text-lg font-extrabold">
        {deactivate ? `Deactivate ${config.singular}?` : `Reactivate ${config.singular}?`}
      </h2>
      <p className="text-sm">
        {deactivate
          ? `${name} will no longer be offered for new records. Existing records keep it. You can reactivate it later.`
          : `${name} will be offered for new records again.`}
      </p>
      {failure !== undefined && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-danger">{writeFailureText(failure)}</p>
          {failure.code === 'CONFLICT' && (
            <button type="button" onClick={onReload} className={BUTTON}>
              Reload
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onConfirm} disabled={busy} className={PRIMARY}>
          {busy ? 'Saving' : deactivate ? 'Deactivate' : 'Reactivate'}
        </button>
        <button type="button" onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
      </div>
    </section>
  );
}
