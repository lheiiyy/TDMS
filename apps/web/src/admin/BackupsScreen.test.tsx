import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError, ApiResult, Capability } from '../auth/client';
import { BackupsView, sizeText, takeOnce, takeOutcome, TakePanel } from './BackupsScreen';
import type { BackupSummary } from './client';
import { canOpen, findItem, visibleGroups } from '../shell/nav';

// FS-40-BACKUPUI: the Backups screen. Synthetic data only.
const SUMMARY: BackupSummary = {
  backup_id: 'BKP-SYNTH-1',
  created_at: '2026-12-29T01:00:00.123456Z',
  trigger: 'on_demand',
  schema_version: 1,
  tables: 5,
  rows: 42,
  data_bytes: 2048,
  data_sha256: 'abc',
};
const OK: ApiResult<BackupSummary> = { ok: true, data: SUMMARY } as ApiResult<BackupSummary>;
const FAIL = {
  ok: false,
  error: { code: 'EXTERNAL', status: 502, message: 'bucket secret detail' } as ApiError,
} as ApiResult<BackupSummary>;
const html = (e: Parameters<typeof renderToString>[0]) => renderToString(e);
const noop = () => undefined;

describe('take button', () => {
  it('shows the id and time only on success', () => {
    const state = takeOutcome(OK);
    expect(state).toEqual({
      status: 'done',
      backupId: 'BKP-SYNTH-1',
      createdAt: SUMMARY.created_at,
    });
    const out = html(<TakePanel take={state} onTake={noop} />);
    expect(out).toContain('BKP-SYNTH-1');
    expect(out).toContain('2026-12-29 01:00 UTC');
    expect(out).not.toContain('abc');
  });
  it('shows the envelope code only on failure, never the server message', () => {
    const state = takeOutcome(FAIL);
    expect(state).toEqual({ status: 'failed', code: 'EXTERNAL' });
    const out = html(<TakePanel take={state} onTake={noop} />);
    expect(out).toContain('EXTERNAL');
    expect(out).not.toContain('bucket');
    expect(out).not.toContain('secret');
  });
  it('is disabled with progress text while running', () => {
    const out = html(<TakePanel take={{ status: 'running' }} onTake={noop} />);
    expect(out).toContain('disabled=""');
    expect(out).toContain('Taking backup');
    expect(html(<TakePanel take={{ status: 'idle' }} onTake={noop} />)).not.toContain(
      'disabled=""',
    );
  });
  it('blocks a second tap while one call runs', async () => {
    const running = { current: false };
    let calls = 0;
    let release: (r: ApiResult<BackupSummary>) => void = noop;
    const call = () => {
      calls += 1;
      return new Promise<ApiResult<BackupSummary>>((resolve) => {
        release = resolve;
      });
    };
    const first = takeOnce(running, call);
    expect(await takeOnce(running, call)).toBeUndefined();
    expect(calls).toBe(1);
    release(OK);
    expect((await first)?.status).toBe('done');
    expect(running.current).toBe(false);
    void takeOnce(running, call);
    expect(calls).toBe(2);
  });
});

describe('backup list', () => {
  const ready = (backups: unknown[]) =>
    ({ status: 'ready', data: { backups } }) as Parameters<typeof BackupsView>[0]['state'];
  it('shows id, created time, trigger, rows and size', () => {
    const out = html(
      <BackupsView state={ready([{ backup_id: 'BKP-SYNTH-1', valid: true, summary: SUMMARY }])} />,
    );
    for (const text of ['BKP-SYNTH-1', '2026-12-29 01:00 UTC', 'on_demand', '42', '2.0 KB'])
      expect(out).toContain(text);
  });
  it('marks an invalid backup', () => {
    const out = html(
      <BackupsView state={ready([{ backup_id: 'BKP-SYNTH-2', valid: false, summary: null }])} />,
    );
    expect(out).toContain('BKP-SYNTH-2 (not valid)');
  });
  it('shows the empty state', () => {
    expect(html(<BackupsView state={ready([])} />)).toContain('There are no backups yet.');
  });
  it('shows the error state with retry, and the denied state for a 403', () => {
    const err = (code: string, status: number) =>
      ({ status: 'error', error: { code, status } as ApiError }) as Parameters<
        typeof BackupsView
      >[0]['state'];
    expect(html(<BackupsView state={err('INTERNAL', 500)} onRetry={noop} />)).toContain(
      'Try again',
    );
    expect(html(<BackupsView state={err('FORBIDDEN', 403)} onRetry={noop} />)).toContain(
      'You do not have access to this screen.',
    );
  });
  it('formats sizes', () => {
    expect(sizeText(10)).toBe('10 B');
    expect(sizeText(1536)).toBe('1.5 KB');
    expect(sizeText(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});

describe('Admin-only visibility', () => {
  it('lists and opens Backups only with PERM-114 at the all scope', () => {
    const item = findItem('#/backups');
    expect(item.id).toBe('backups');
    const names = (caps: Capability[]) =>
      visibleGroups(caps).flatMap((g) => g.items.map((i) => i.id));
    expect(names([])).not.toContain('backups');
    expect(names([{ perm: 'PERM-113', scope: 'all' }])).not.toContain('backups');
    expect(names([{ perm: 'PERM-114', scope: 'all' }])).toContain('backups');
    expect(canOpen(item, [{ perm: 'PERM-114', scope: 'all' }])).toBe(true);
    expect(canOpen(item, [{ perm: 'PERM-114', scope: 'stores' }])).toBe(false);
  });
});
