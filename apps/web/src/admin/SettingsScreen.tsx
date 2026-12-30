import { useRef, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import type { ApiError } from '../auth/client';
import { adminApi, type SettingDetail, type SettingView } from './client';
import { DetailPanel, PanelContent } from './DetailPanel';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { SettingForm } from './SettingForm';
import {
  checkSettingForm,
  initialSettingValues,
  settingBody,
  settingFailureText,
  settingHead,
  settingServerProblems,
  type SettingFormValues,
} from './settingForms';
import { useLoad, type LoadState } from './useLoad';
import type { FormProblems } from './userForms';

export function SettingHistory({ detail }: { detail: SettingDetail }) {
  return (
    <section aria-labelledby="setting-history-title" className="flex flex-col gap-2">
      <h2 id="setting-history-title" className="text-lg font-extrabold">
        History of {detail.key}
      </h2>
      {detail.history.length === 0 ? (
        <p className="text-sm text-ink-secondary">This setting has no saved versions.</p>
      ) : (
        <DataTable
          caption={`History of ${detail.key}`}
          columns={['Effective from', 'Value', 'Reason']}
          rows={detail.history.map((row) => [row.effective_from, row.value, row.reason ?? ''])}
        />
      )}
    </section>
  );
}

export function SettingsView({
  state,
  onOpen,
  onEdit,
  onRetry,
}: {
  state: LoadState<SettingView[]>;
  onOpen: (key: string) => void;
  /** Opens the form that sets or changes a value (FS-40-SETTINGSEED). */
  onEdit?: (key: string) => void;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Settings"
      note="Admin can set a value that is not set yet and change a value. A change starts on its effective date and the earlier values stay in the history."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no settings to show."
      onRetry={onRetry}
    >
      {(rows) => (
        <DataTable
          caption="Settings"
          columns={[
            'Setting',
            'Group',
            'Type',
            'Value in force',
            'Effective from',
            'Reason',
            'Actions',
          ]}
          rows={rows.map((row) => [
            row.key,
            row.group,
            row.value_type,
            row.in_force === null ? 'Not set' : row.in_force.value,
            row.in_force === null ? '' : row.in_force.effective_from,
            row.in_force?.reason ?? '',
            <div key="actions" className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpen(row.key);
                }}
                aria-label={`Show history of ${row.key}`}
                className="min-h-touch rounded-lg border border-input-line px-3 text-sm font-semibold"
              >
                History
              </button>
              {onEdit !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    onEdit(row.key);
                  }}
                  aria-label={
                    row.in_force === null ? `Set value of ${row.key}` : `Change value of ${row.key}`
                  }
                  className="min-h-touch rounded-lg border border-input-line px-3 text-sm font-semibold"
                >
                  {row.in_force === null ? 'Set value' : 'Edit'}
                </button>
              )}
            </div>,
          ])}
        />
      )}
    </ScreenFrame>
  );
}

function HistoryLoader({ settingKey }: { settingKey: string }) {
  const { state, reload } = useLoad(() => adminApi.setting(settingKey), settingKey);
  return (
    <DetailPanel label={`History of ${settingKey}`} status={state.status}>
      <PanelContent
        state={state}
        failedText="The history could not be loaded. Try again."
        onRetry={reload}
      >
        {(detail) => <SettingHistory detail={detail} />}
      </PanelContent>
    </DetailPanel>
  );
}

const EMPTY: SettingFormValues = { value: '', effective_from: '', reason: '' };

/** Today as yyyy-mm-dd in the local time zone of the device. */
function localToday(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function SettingsScreen() {
  const { state, reload } = useLoad(() => adminApi.settings(), 'settings');
  const { reportError, refreshAccess } = useAuth();
  // `opening` counts the presses, so pressing the button again loads again and shows the panel.
  const [open, setOpen] = useState<{ key: string; opening: number } | undefined>(undefined);
  // The setting with its history: the list has only the value in force, but a new version must
  // supersede the newest one, which may start in the future.
  const [editing, setEditing] = useState<SettingDetail | undefined>(undefined);
  const [loadingKey, setLoadingKey] = useState<string | undefined>(undefined);
  const [loadFailure, setLoadFailure] = useState<ApiError | undefined>(undefined);
  // Counts the presses of Edit, so only the answer to the last press opens the form.
  const opening = useRef(0);
  const [values, setValues] = useState<SettingFormValues>(EMPTY);
  const [problems, setProblems] = useState<FormProblems>({});
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | undefined>(undefined);

  const close = () => {
    setEditing(undefined);
    setProblems({});
    setFailure(undefined);
  };
  const startEdit = async (key: string) => {
    opening.current += 1;
    const press = opening.current;
    close();
    setNotice(undefined);
    setLoadFailure(undefined);
    setLoadingKey(key);
    const result = await adminApi.setting(key);
    if (press !== opening.current) return;
    setLoadingKey(undefined);
    if (!result.ok) {
      reportError(result.error);
      if (result.error.status === 403) void refreshAccess();
      setLoadFailure(result.error);
      return;
    }
    setValues(initialSettingValues(result.data, localToday()));
    setEditing(result.data);
  };
  const submit = async () => {
    if (editing === undefined) return;
    const found = checkSettingForm(values);
    setProblems(found);
    if (Object.keys(found).length > 0) {
      setFailure({ code: 'VALIDATION', status: 400 });
      return;
    }
    setBusy(true);
    setFailure(undefined);
    const result = await adminApi.setSetting(
      editing.key,
      settingBody(values, settingHead(editing)?.id ?? null),
    );
    setBusy(false);
    if (result.ok) {
      setNotice(`Saved ${editing.key}. The new value starts on ${result.data.effective_from}.`);
      close();
      reload();
      return;
    }
    reportError(result.error);
    if (result.error.status === 403) void refreshAccess();
    setFailure(result.error);
    setProblems(settingServerProblems(result.error));
  };
  return (
    <div className="flex flex-col gap-4">
      {notice !== undefined && (
        <p role="status" className="text-sm font-semibold">
          {notice}
        </p>
      )}
      <SettingsView
        state={state}
        onOpen={(key) => {
          setOpen((last) => ({ key, opening: (last?.opening ?? 0) + 1 }));
        }}
        onEdit={(key) => {
          void startEdit(key);
        }}
        onRetry={reload}
      />
      {loadingKey !== undefined && (
        <p role="status" className="text-sm text-ink-secondary">
          Loading {loadingKey}.
        </p>
      )}
      {loadFailure !== undefined && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {settingFailureText(loadFailure)}
        </p>
      )}
      {editing !== undefined && (
        <SettingForm
          setting={editing}
          values={values}
          problems={problems}
          failure={failure}
          busy={busy}
          onChange={(name, value) => {
            setValues((last) => ({ ...last, [name]: value }));
            setProblems((last) =>
              Object.fromEntries(Object.entries(last).filter(([k]) => k !== name)),
            );
          }}
          onSubmit={() => {
            void submit();
          }}
          onCancel={close}
          onReload={() => {
            close();
            reload();
          }}
        />
      )}
      {open !== undefined && <HistoryLoader key={open.opening} settingKey={open.key} />}
    </div>
  );
}
