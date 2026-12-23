// FS-30: the views of the master data list and form pattern. Pure: props in, markup out, so every
// state (loading, empty, error, permission-denied, conflict, validation errors) is tested without
// a browser. The stateful screen is MasterDataScreen.
import type { FormEvent, ReactNode } from 'react';
import type { ApiError } from '../auth/client';
import { formatStamp, statusText } from '../admin/format';
import { DataTable, FailedState, LoadMore, TITLE_CLASS } from '../admin/ScreenFrame';
import type { LoadState } from '../admin/useLoad';
import { TextField } from '../auth/fields';
import { fieldsFor, rowText } from './formRules';
import type {
  EntityConfig,
  FieldDef,
  FormErrors,
  FormValues,
  MasterRow,
  Option,
  OptionsByField,
  StatusFilter,
} from './types';

const BUTTON = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
const PRIMARY = 'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent';
const CARD = 'flex flex-col gap-3 rounded-lg border border-card-line bg-surface p-4';

export const OPTIONS_FAILED_TEXT =
  'The choices for some entries could not be loaded. Close this form and open it again.';
export const REASON_MAX = 500;
export const CONFLICT_TEXT =
  'This record was changed by someone else. Reload to see the latest version, then try again.';
export const STATUS_LABELS: Record<StatusFilter, string> = {
  active: 'Active',
  inactive: 'Inactive',
  all: 'All',
};

/** The state of the choices behind the select fields of one screen. */
export type OptionsState = 'loading' | 'error' | 'ready';

/** The choices of a field: a fixed list, or the ones loaded from the lookup or master data list. */
export function optionsOf(field: FieldDef, loaded: OptionsByField): readonly Option[] {
  if (field.source?.kind === 'fixed') return field.source.options;
  return loaded[field.name] ?? [];
}

/** What a stored value looks like in a list or a detail: the label of a choice, or the text; none is "None". */
export function displayValue(
  field: FieldDef | undefined,
  value: unknown,
  loaded: OptionsByField,
): string {
  if (value === null || value === undefined || value === '') return 'None';
  const text = field === undefined ? String(value) : rowText(field, value);
  if (field?.source !== undefined) {
    const match = optionsOf(field, loaded).find((option) => option.value === text);
    if (match) return match.label;
  }
  return text;
}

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
  options = {},
  onOpen,
  onMore,
  loadingMore,
  moreFailed,
  onRetry,
}: {
  config: EntityConfig;
  state: LoadState<MasterRow[]>;
  /** The loaded choices, so a brand or region shows its name and not its id. */
  options?: OptionsByField;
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
          ...config.columns.map((c) =>
            displayValue(
              config.fields.find((f) => f.name === c.name),
              row[c.name],
              options,
            ),
          ),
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
  options = {},
  onEdit,
  onToggle,
  onClose,
}: {
  config: EntityConfig;
  row: MasterRow;
  options?: OptionsByField;
  onEdit: () => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const name = cellText(row[config.nameField]);
  const active = row.status === 'active';
  const rows: [string, string][] = [
    ...config.fields.map((f): [string, string] => [f.label, displayValue(f, row[f.name], options)]),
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

/** A labelled select: label above, 16 px text, 44 px target, the message under it. */
function SelectField({
  id,
  label,
  value,
  options,
  loading,
  allowNone,
  error,
  describedBy,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly Option[];
  loading: boolean;
  allowNone: boolean;
  error?: string;
  describedBy?: string;
  onChange: (value: string) => void;
}) {
  const errorId = `${id}-error`;
  const described = [error === undefined ? undefined : errorId, describedBy]
    .filter(Boolean)
    .join(' ');
  // A stored value that is no longer an active choice stays selectable so an edit does not drop it.
  const known = options.some((option) => option.value === value);
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-[11.5px] font-extrabold tracking-[0.07em] text-secondary-ink uppercase"
      >
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={loading}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={described === '' ? undefined : described}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className={`min-h-touch rounded-[13px] border-[1.5px] bg-surface px-3 text-base ${error === undefined ? 'border-input-line' : 'border-danger'}`}
      >
        {(allowNone || value === '') && <option value="">{loading ? 'Loading' : 'None'}</option>}
        {!known && value !== '' && <option value={value}>{value}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error !== undefined && (
        <p id={errorId} className="text-[13px] font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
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
  options = {},
  optionsState = 'ready',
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
  options?: OptionsByField;
  optionsState?: OptionsState;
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
      {optionsState === 'error' && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {OPTIONS_FAILED_TEXT}
        </p>
      )}
      {fieldsFor(config, mode).map((field) => (
        <div key={field.name} className="flex flex-col gap-1">
          {field.kind === 'select' || field.kind === 'bool' ? (
            <SelectField
              id={`field-${field.name}`}
              label={field.required ? field.label : `${field.label} (optional)`}
              value={values[field.name] ?? ''}
              options={optionsOf(field, options)}
              loading={optionsState === 'loading' && field.source?.kind !== 'fixed'}
              allowNone={!field.required}
              error={errors[field.name]}
              describedBy={field.help === undefined ? undefined : `help-${field.name}`}
              onChange={(value) => {
                onChange(field.name, value);
              }}
            />
          ) : (
            <TextField
              id={`field-${field.name}`}
              label={field.required ? field.label : `${field.label} (optional)`}
              value={values[field.name] ?? ''}
              mono={field.upper === true}
              inputMode={field.kind === 'int' ? 'numeric' : undefined}
              maxLength={field.max + 20}
              autoComplete="off"
              errors={errors[field.name] === undefined ? undefined : [errors[field.name]!]}
              describedBy={field.help === undefined ? undefined : `help-${field.name}`}
              onChange={(event) => {
                onChange(field.name, event.target.value);
              }}
            />
          )}
          {field.help !== undefined && (
            <p id={`help-${field.name}`} className="text-sm text-ink-secondary">
              {field.help}
            </p>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy ? 'Saving' : 'Save'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={BUTTON}>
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
  errors = {},
  reason = '',
  onReason,
  onConfirm,
  onCancel,
  onReload,
}: {
  config: EntityConfig;
  row: MasterRow;
  busy: boolean;
  failure?: ApiError;
  /** Field messages of the write (a reactivate can fail on `name`; a deactivate on `reason`). */
  errors?: FormErrors;
  reason?: string;
  /** Present only where the API needs a reason to deactivate (locations, WF-011). */
  onReason?: (value: string) => void;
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
      {deactivate && onReason !== undefined && (
        <TextField
          id="field-reason"
          label="Reason"
          value={reason}
          maxLength={REASON_MAX + 20}
          autoComplete="off"
          errors={errors.reason === undefined ? undefined : [errors.reason]}
          onChange={(event) => {
            onReason(event.target.value);
          }}
        />
      )}
      {failure !== undefined && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-danger">{writeFailureText(failure)}</p>
          {Object.entries(errors)
            .filter(([name]) => name !== 'reason')
            .map(([name, message]) => (
              <p key={name} className="text-sm font-semibold text-danger">
                {message}
              </p>
            ))}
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
        <button type="button" onClick={onCancel} disabled={busy} className={BUTTON}>
          Cancel
        </button>
      </div>
    </section>
  );
}
