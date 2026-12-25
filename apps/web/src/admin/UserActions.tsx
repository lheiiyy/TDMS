// FS-21: the write panels of the Users screen. Pure views: props in, markup out. The temporary password
// exists only in the props of `TemporaryPasswordPanel`; the screen clears it when the panel closes.
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ApiError } from '../auth/client';
import { TextField } from '../auth/fields';
import {
  REASON_MAX,
  ROLE_CHOICES,
  type CreateValues,
  type FormProblems,
  reactivationDuplicateText,
  userWriteFailureText,
} from './userForms';

const BUTTON = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
const PRIMARY = 'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent';
const CARD = 'flex flex-col gap-3 rounded-lg border border-card-line bg-surface p-4';
const LABEL = 'text-[11.5px] font-extrabold tracking-[0.07em] text-secondary-ink uppercase';

function Failure({
  failure,
  text,
  onReload,
}: {
  failure: ApiError | undefined;
  /** Replaces the general text of the error code. */
  text?: string;
  onReload: () => void;
}) {
  if (failure === undefined) return null;
  return (
    <div role="alert" className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-danger">{text ?? userWriteFailureText(failure)}</p>
      {failure.code === 'CONFLICT' && (
        <button type="button" onClick={onReload} className={BUTTON}>
          Reload
        </button>
      )}
    </div>
  );
}

function RoleSelect({
  id,
  value,
  exclude,
  error,
  onChange,
}: {
  id: string;
  value: string;
  exclude?: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        Role
      </label>
      <select
        id={id}
        value={value}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="min-h-touch rounded-[13px] border-[1.5px] border-input-line bg-surface px-3 text-base"
      >
        <option value="">Choose a role</option>
        {ROLE_CHOICES.filter((r) => r.value !== exclude).map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      {error !== undefined && (
        <p id={`${id}-error`} className="text-[13px] font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function ReasonField({
  value,
  optional,
  error,
  onChange,
}: {
  value: string;
  optional?: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      id="field-reason"
      label={optional ? 'Reason (optional)' : 'Reason'}
      value={value}
      maxLength={REASON_MAX + 20}
      autoComplete="off"
      errors={error === undefined ? undefined : [error]}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

function Panel({
  titleId,
  title,
  onSubmit,
  children,
}: {
  titleId: string;
  title: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form aria-labelledby={titleId} onSubmit={submit} noValidate className={CARD}>
      <h2 id={titleId} className="text-lg font-extrabold">
        {title}
      </h2>
      {children}
    </form>
  );
}

function Buttons({
  busy,
  submitText,
  onCancel,
}: {
  busy: boolean;
  submitText: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={busy} className={PRIMARY}>
        {busy ? 'Saving' : submitText}
      </button>
      <button type="button" disabled={busy} onClick={onCancel} className={BUTTON}>
        Cancel
      </button>
    </div>
  );
}

/** The create form (PERM-110). */
export function CreateUserForm({
  values,
  problems,
  failure,
  busy,
  onChange,
  onSubmit,
  onCancel,
  onReload,
}: {
  values: CreateValues;
  problems: FormProblems;
  failure?: ApiError;
  busy: boolean;
  onChange: (name: keyof CreateValues, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  return (
    <Panel titleId="user-create-title" title="New user" onSubmit={onSubmit}>
      <p className="text-sm text-ink-secondary">
        A temporary password is made for the new user and shown once on the next screen. The user
        must change it at the first sign-in.
      </p>
      <Failure failure={failure} onReload={onReload} />
      <TextField
        id="field-hr_employee_no"
        label="Employee ID"
        value={values.hr_employee_no}
        inputMode="numeric"
        autoComplete="off"
        errors={problems.hr_employee_no === undefined ? undefined : [problems.hr_employee_no]}
        onChange={(event) => {
          onChange('hr_employee_no', event.target.value);
        }}
      />
      <TextField
        id="field-short_name"
        label="Name"
        value={values.short_name}
        maxLength={80}
        autoComplete="off"
        errors={problems.short_name === undefined ? undefined : [problems.short_name]}
        onChange={(event) => {
          onChange('short_name', event.target.value);
        }}
      />
      <RoleSelect
        id="field-role_code"
        value={values.role_code}
        error={problems.role_code}
        onChange={(value) => {
          onChange('role_code', value);
        }}
      />
      <ReasonField
        value={values.reason}
        optional
        error={problems.reason}
        onChange={(value) => {
          onChange('reason', value);
        }}
      />
      <Buttons busy={busy} submitText="Create user" onCancel={onCancel} />
    </Panel>
  );
}

/** The change-role form (PERM-110; never for the signed-in user's own row). */
export function RoleForm({
  name,
  currentRole,
  role,
  reason,
  problems,
  failure,
  busy,
  onRole,
  onReason,
  onSubmit,
  onCancel,
  onReload,
}: {
  name: string;
  currentRole: string;
  role: string;
  reason: string;
  problems: FormProblems;
  failure?: ApiError;
  busy: boolean;
  onRole: (value: string) => void;
  onReason: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  return (
    <Panel titleId="user-role-title" title={`Change role of ${name}`} onSubmit={onSubmit}>
      <Failure failure={failure} onReload={onReload} />
      <RoleSelect
        id="field-role_code"
        value={role}
        exclude={currentRole}
        error={problems.role_code}
        onChange={onRole}
      />
      <ReasonField value={reason} error={problems.reason} onChange={onReason} />
      <Buttons busy={busy} submitText="Change role" onCancel={onCancel} />
    </Panel>
  );
}

/** The deactivate or reactivate form (PERM-115 or PERM-110; WF-012). */
export function StatusForm({
  name,
  deactivate,
  reason,
  problems,
  failure,
  busy,
  onReason,
  onSubmit,
  onCancel,
  onReload,
}: {
  name: string;
  deactivate: boolean;
  reason: string;
  problems: FormProblems;
  failure?: ApiError;
  busy: boolean;
  onReason: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  return (
    <Panel
      titleId="user-status-title"
      title={deactivate ? `Deactivate ${name}?` : `Reactivate ${name}?`}
      onSubmit={onSubmit}
    >
      <p className="text-sm">
        {deactivate
          ? 'The user is signed out of every open session at once and cannot sign in. History is kept. You can reactivate the user later.'
          : 'The user can sign in again with the current password. History is kept.'}
      </p>
      <Failure
        failure={failure}
        text={deactivate || failure === undefined ? undefined : reactivationDuplicateText(failure)}
        onReload={onReload}
      />
      <ReasonField value={reason} error={problems.reason} onChange={onReason} />
      <Buttons
        busy={busy}
        submitText={deactivate ? 'Deactivate' : 'Reactivate'}
        onCancel={onCancel}
      />
    </Panel>
  );
}

/**
 * The one-time temporary password (FS-21 pick (a)). It is shown only here, never in a URL, a log or a
 * stored value; closing the panel is the only way out and the screen drops the value then.
 */
export function TemporaryPasswordPanel({
  name,
  password,
  onDone,
}: {
  name: string;
  password: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<'yes' | 'failed' | undefined>(undefined);
  const copy = () => {
    navigator.clipboard.writeText(password).then(
      () => {
        setCopied('yes');
      },
      () => {
        setCopied('failed');
      },
    );
  };
  return (
    <section aria-labelledby="user-password-title" className={CARD}>
      <h2 id="user-password-title" className="text-lg font-extrabold">
        {`${name} was created`}
      </h2>
      <p className="text-sm">
        This is the temporary password. It is shown once and cannot be shown again. Give it to the
        user in person. The user must change it at the first sign-in.
      </p>
      <p
        data-testid="temporary-password"
        className="w-fit rounded-lg border border-input-line bg-page px-3 py-2 font-mono text-lg font-bold break-all select-all"
      >
        {password}
      </p>
      <p role="status" aria-live="polite" className="text-sm font-semibold text-success">
        {copied === 'yes'
          ? 'Copied.'
          : copied === 'failed'
            ? 'Copy failed. Select it and copy by hand.'
            : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={BUTTON}>
          Copy
        </button>
        <button type="button" onClick={onDone} className={PRIMARY}>
          I have noted it. Close
        </button>
      </div>
    </section>
  );
}
