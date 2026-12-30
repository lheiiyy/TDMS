// FS-40-SETTINGSEED: the form that sets or changes one setting (PERM-112). A pure view: props in, markup out.
import type { FormEvent } from 'react';
import type { ApiError } from '../auth/client';
import { TextField } from '../auth/fields';
import type { SettingDetail } from './client';
import { pendingVersion, settingFailureText, type SettingFormValues } from './settingForms';
import type { FormProblems } from './userForms';

const BUTTON = 'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
const PRIMARY = 'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent';

export function SettingForm({
  setting,
  values,
  problems,
  failure,
  busy,
  onChange,
  onSubmit,
  onCancel,
  onReload,
}: {
  setting: SettingDetail;
  values: SettingFormValues;
  problems: FormProblems;
  failure?: ApiError;
  busy: boolean;
  onChange: (name: keyof SettingFormValues, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const unset = setting.in_force === null;
  const pending = pendingVersion(setting);
  const title = unset ? `Set a value for ${setting.key}` : `Change ${setting.key}`;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  const field = (name: keyof SettingFormValues, label: string, extra = {}) => (
    <TextField
      id={`setting-${name}`}
      label={label}
      value={values[name]}
      autoComplete="off"
      errors={problems[name] === undefined ? undefined : [problems[name]]}
      onChange={(event) => {
        onChange(name, event.target.value);
      }}
      {...extra}
    />
  );
  return (
    <form
      aria-labelledby="setting-form-title"
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-3 rounded-lg border border-card-line bg-surface p-4"
    >
      <h2 id="setting-form-title" className="text-lg font-extrabold">
        {title}
      </h2>
      <p className="text-sm text-ink-secondary">
        Group {setting.group}, type {setting.value_type}.
        {unset
          ? ' This setting has no value yet.'
          : ` Current value: ${setting.in_force?.value ?? ''}, from ${setting.in_force?.effective_from ?? ''}.`}
        {pending !== null && ` Pending value: ${pending.value}, from ${pending.effective_from}.`}{' '}
        The new value starts on the effective date and the earlier values stay in the history.
      </p>
      {failure !== undefined && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-danger">{settingFailureText(failure)}</p>
          {failure.code === 'CONFLICT' && (
            <button type="button" onClick={onReload} className={BUTTON}>
              Reload
            </button>
          )}
        </div>
      )}
      {field('value', 'Value')}
      {field('effective_from', 'Effective from (yyyy-mm-dd)', { inputMode: 'numeric' })}
      {field('reason', 'Reason (optional)')}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>
          {busy ? 'Saving' : 'Save value'}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={BUTTON}>
          Cancel
        </button>
      </div>
    </form>
  );
}
