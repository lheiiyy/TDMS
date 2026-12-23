import { useState } from 'react';
import { adminApi, type SettingDetail, type SettingView } from './client';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { useLoad, type LoadState } from './useLoad';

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
  onRetry,
}: {
  state: LoadState<SettingView[]>;
  onOpen: (key: string) => void;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Settings"
      note="View only. Editing a setting is not available yet."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no settings to show."
      onRetry={onRetry}
    >
      {(rows) => (
        <DataTable
          caption="Settings"
          columns={['Setting', 'Group', 'Type', 'Value in force', 'Effective from', 'Reason', '']}
          rows={rows.map((row) => [
            row.key,
            row.group,
            row.value_type,
            row.in_force === null ? 'Not set' : row.in_force.value,
            row.in_force === null ? '' : row.in_force.effective_from,
            row.in_force?.reason ?? '',
            <button
              key="history"
              type="button"
              onClick={() => {
                onOpen(row.key);
              }}
              aria-label={`Show history of ${row.key}`}
              className="min-h-touch rounded-lg border border-input-line px-3 text-sm font-semibold"
            >
              History
            </button>,
          ])}
        />
      )}
    </ScreenFrame>
  );
}

function HistoryLoader({ settingKey }: { settingKey: string }) {
  const { state } = useLoad(() => adminApi.setting(settingKey), settingKey);
  if (state.status === 'loading')
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  if (state.status === 'error')
    return (
      <p role="alert" className="text-sm font-semibold text-danger">
        The history could not be loaded. Try again.
      </p>
    );
  return <SettingHistory detail={state.data} />;
}

export function SettingsScreen() {
  const { state, reload } = useLoad(() => adminApi.settings(), 'settings');
  const [open, setOpen] = useState<string | undefined>(undefined);
  return (
    <div className="flex flex-col gap-4">
      <SettingsView state={state} onOpen={setOpen} onRetry={reload} />
      {open !== undefined && <HistoryLoader key={open} settingKey={open} />}
    </div>
  );
}
