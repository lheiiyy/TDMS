import { useState } from 'react';
import { adminApi, type SettingDetail, type SettingView } from './client';
import { DetailPanel, PanelContent } from './DetailPanel';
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

export function SettingsScreen() {
  const { state, reload } = useLoad(() => adminApi.settings(), 'settings');
  // `opening` counts the presses, so pressing the button again loads again and shows the panel.
  const [open, setOpen] = useState<{ key: string; opening: number } | undefined>(undefined);
  return (
    <div className="flex flex-col gap-4">
      <SettingsView
        state={state}
        onOpen={(key) => {
          setOpen((last) => ({ key, opening: (last?.opening ?? 0) + 1 }));
        }}
        onRetry={reload}
      />
      {open !== undefined && <HistoryLoader key={open.opening} settingKey={open.key} />}
    </div>
  );
}
