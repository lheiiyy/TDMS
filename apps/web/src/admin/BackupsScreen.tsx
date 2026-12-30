// FS-40-BACKUPUI: the Admin "Backups" screen (PERM-114). Web only, on the FS-26 routes. It shows the
// backup id, time, trigger, rows and size the list returns, and a failure as its envelope code only.
// It never shows an endpoint, a bucket, a key or a store setting. The API stays the real gate.
import { useRef, useState } from 'react';
import type { ApiResult } from '../auth/client';
import { adminApi, type BackupEntry, type BackupSummary } from './client';
import { formatStamp } from './format';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { useLoad, type LoadState } from './useLoad';

const PRIMARY = 'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent';

/** The result of a take, as the screen keeps it: nothing yet, a confirmation, or the error code. */
export type TakeState =
  | { readonly status: 'idle' }
  | { readonly status: 'running' }
  | { readonly status: 'done'; readonly backupId: string; readonly createdAt: string }
  | { readonly status: 'failed'; readonly code: string };

/** A size in bytes as text ("1,234 B" below 1 KB, then KB and MB). Pure. */
export function sizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The state after a take call returns: the id and time on success, the envelope code on failure. Pure. */
export function takeOutcome(result: ApiResult<BackupSummary>): TakeState {
  return result.ok
    ? { status: 'done', backupId: result.data.backup_id, createdAt: result.data.created_at }
    : { status: 'failed', code: result.error.code };
}

/**
 * Runs `call` unless one is already running (the double-tap guard). `running` is a mutable flag
 * (a React ref in the screen). Returns undefined when the tap was blocked.
 */
export async function takeOnce(
  running: { current: boolean },
  call: () => Promise<ApiResult<BackupSummary>>,
): Promise<TakeState | undefined> {
  if (running.current) return undefined;
  running.current = true;
  try {
    return takeOutcome(await call());
  } finally {
    running.current = false;
  }
}

export function TakePanel({ take, onTake }: { take: TakeState; onTake: () => void }) {
  const running = take.status === 'running';
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onTake}
        disabled={running}
        aria-busy={running}
        className={`${PRIMARY} disabled:opacity-60`}
      >
        {running ? 'Taking backup…' : 'Take backup'}
      </button>
      {take.status === 'done' && (
        <p role="status" className="text-sm font-semibold">
          Backup {take.backupId} taken at {formatStamp(take.createdAt)}.
        </p>
      )}
      {take.status === 'failed' && (
        <p role="alert" className="text-sm font-semibold text-danger">
          The backup failed. Error code: {take.code}
        </p>
      )}
    </div>
  );
}

export function BackupsView({
  state,
  onRetry,
}: {
  state: LoadState<{ backups: BackupEntry[] }>;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Backups"
      state={state}
      isEmpty={(data) => data.backups.length === 0}
      emptyText="There are no backups yet."
      onRetry={onRetry}
    >
      {(data) => (
        <DataTable
          caption="Backups, newest first"
          columns={['Backup', 'Created', 'Trigger', 'Rows', 'Size']}
          rows={data.backups.map((entry) => [
            entry.valid ? entry.backup_id : `${entry.backup_id} (not valid)`,
            entry.summary ? formatStamp(entry.summary.created_at) : '',
            entry.summary?.trigger ?? '',
            entry.summary ? String(entry.summary.rows) : '',
            entry.summary ? sizeText(entry.summary.data_bytes) : '',
          ])}
        />
      )}
    </ScreenFrame>
  );
}

/** The screen: the take button above the list; the list is read again after a take. */
export function BackupsScreen() {
  const { state, reload } = useLoad(() => adminApi.backups(), 'backups');
  const [take, setTake] = useState<TakeState>({ status: 'idle' });
  const running = useRef(false);
  const onTake = () => {
    setTake({ status: 'running' });
    void takeOnce(running, () => adminApi.takeBackup()).then((next) => {
      if (next === undefined) return;
      setTake(next);
      reload();
    });
  };
  return (
    <div className="flex flex-col gap-4">
      <TakePanel take={take} onTake={onTake} />
      <BackupsView state={state} onRetry={reload} />
    </div>
  );
}
