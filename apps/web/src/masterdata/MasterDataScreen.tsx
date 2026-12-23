// FS-30: the stateful master data screen. One component for every entity; the entity is a config.
// Reads use the shared paging hook; a write reports its error to the session (401 returns to
// sign-in, 403 reads the capability list again) and the reload follows every success.
import { useEffect, useMemo, useState } from 'react';
import type { ApiError, ApiResult } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import { DetailPanel } from '../admin/DetailPanel';
import { usePaged } from '../admin/paging';
import { loadOptions, masterApi } from './client';
import {
  checkValues,
  createBody,
  editBody,
  initialValues,
  NOTHING_CHANGED,
  reasonProblem,
  serverFieldErrors,
} from './formRules';
import {
  ConfirmStep,
  MasterDetail,
  MasterForm,
  MasterFrame,
  MasterListView,
  openButtonId,
  type OptionsState,
  Toolbar,
} from './MasterViews';
import type {
  EntityConfig,
  FormErrors,
  FormValues,
  MasterRow,
  OptionsByField,
  StatusFilter,
} from './types';

/**
 * Loads the choices of the select fields once per screen from the existing read routes. A failure
 * leaves the form usable for fields without a list and says so; a 401 returns to sign-in.
 */
function useOptions(config: EntityConfig): { options: OptionsByField; state: OptionsState } {
  const { reportError } = useAuth();
  const [loaded, setLoaded] = useState<{
    key: string;
    options: OptionsByField;
    state: OptionsState;
  }>({ key: '', options: {}, state: 'loading' });
  useEffect(() => {
    const wanted = config.fields.filter((f) => f.source !== undefined && f.source.kind !== 'fixed');
    if (wanted.length === 0) return undefined;
    let live = true;
    void Promise.all(wanted.map((f) => loadOptions(f.source!))).then((results) => {
      if (!live) return;
      const next: Record<string, readonly { value: string; label: string }[]> = {};
      let failed = false;
      results.forEach((result, index) => {
        if (result.ok) next[wanted[index]!.name] = result.data;
        else {
          failed = true;
          reportError(result.error);
        }
      });
      setLoaded({ key: config.id, options: next, state: failed ? 'error' : 'ready' });
    });
    return () => {
      live = false;
    };
  }, [config, reportError]);
  const needed = config.fields.some((f) => f.source !== undefined && f.source.kind !== 'fixed');
  if (!needed) return { options: {}, state: 'ready' };
  return loaded.key === config.id ? loaded : { options: {}, state: 'loading' };
}

type Panel =
  | { readonly kind: 'none' }
  | { readonly kind: 'detail'; readonly id: string; readonly opening: number }
  | { readonly kind: 'create'; readonly opening: number }
  | { readonly kind: 'edit'; readonly id: string; readonly opening: number }
  | { readonly kind: 'confirm'; readonly id: string; readonly opening: number };

export function MasterDataScreen({ config }: { config: EntityConfig }) {
  const { reportError, refreshAccess } = useAuth();
  const api = useMemo(() => masterApi(config.path), [config.path]);
  const [status, setStatus] = useState<StatusFilter>('active');
  const paged = usePaged((cursor) => api.list(status, cursor), `${config.id}:${status}`);
  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [reason, setReason] = useState('');
  const choices = useOptions(config);

  const rows = paged.state.status === 'ready' ? paged.state.data : [];
  const rowOf = (id: string): MasterRow | undefined => rows.find((r) => r.id === id);
  const row = panel.kind === 'none' || panel.kind === 'create' ? undefined : rowOf(panel.id);
  const opening = (last: Panel) => (last.kind === 'none' ? 1 : last.opening + 1);

  const open = (next: (n: number) => Panel, prefill?: FormValues) => {
    setFailure(undefined);
    setErrors({});
    setNotice(undefined);
    if (prefill) setValues(prefill);
    setPanel((last) => next(opening(last)));
  };
  const closeTo = (focusId?: string) => {
    setPanel({ kind: 'none' });
    setFailure(undefined);
    setErrors({});
    if (focusId !== undefined) document.getElementById(openButtonId(focusId))?.focus();
  };
  const reloadAll = () => {
    closeTo();
    paged.reload();
  };

  /** Runs one write. A success reloads the list and says so; a failure stays in the panel. */
  const write = async (call: () => Promise<ApiResult<MasterRow>>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    const result = await call();
    setBusy(false);
    if (result.ok) {
      setPanel({ kind: 'none' });
      setNotice(done);
      paged.reload();
      return;
    }
    reportError(result.error);
    if (result.error.status === 403) void refreshAccess();
    setFailure(result.error);
    if (result.error.code === 'VALIDATION') setErrors(serverFieldErrors(config, result.error));
  };

  const submit = () => {
    const mode = panel.kind === 'create' ? 'create' : 'edit';
    const found = checkValues(config, mode, values);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    setErrors({});
    if (panel.kind === 'create') {
      void write(
        () => api.create(createBody(config, values)),
        `The ${config.singular} was created.`,
      );
      return;
    }
    if (panel.kind !== 'edit' || !row) return;
    const body = editBody(config, row, values);
    if (body === undefined) {
      setErrors({ $: NOTHING_CHANGED });
      return;
    }
    void write(() => api.update(row.id, body), `The ${config.singular} was saved.`);
  };

  const toolbar = (
    <Toolbar
      config={config}
      status={status}
      onStatus={(next) => {
        closeTo();
        setNotice(undefined);
        setStatus(next);
      }}
      onNew={() => {
        open((n) => ({ kind: 'create', opening: n }), initialValues(config));
      }}
    />
  );
  const denied =
    paged.state.status === 'error' &&
    (paged.state.error.code === 'FORBIDDEN' || paged.state.error.status === 403);

  return (
    <MasterFrame config={config} denied={denied} notice={notice} toolbar={toolbar}>
      {panel.kind === 'create' && (
        <DetailPanel key={panel.opening} label={`New ${config.singular}`}>
          <MasterForm
            config={config}
            mode="create"
            values={values}
            errors={errors}
            failure={failure}
            busy={busy}
            options={choices.options}
            optionsState={choices.state}
            onChange={(name, value) => {
              setValues((v) => ({ ...v, [name]: value }));
            }}
            onSubmit={submit}
            onCancel={() => {
              closeTo();
            }}
            onReload={reloadAll}
          />
        </DetailPanel>
      )}
      {row && panel.kind === 'detail' && (
        <DetailPanel key={panel.opening} label={`Detail of ${config.singular}`}>
          <MasterDetail
            config={config}
            row={row}
            options={choices.options}
            onEdit={() => {
              open((n) => ({ kind: 'edit', id: row.id, opening: n }), initialValues(config, row));
            }}
            onToggle={() => {
              setReason('');
              open((n) => ({ kind: 'confirm', id: row.id, opening: n }));
            }}
            onClose={() => {
              closeTo(row.id);
            }}
          />
        </DetailPanel>
      )}
      {row && panel.kind === 'edit' && (
        <DetailPanel key={panel.opening} label={`Edit ${config.singular}`}>
          <MasterForm
            config={config}
            mode="edit"
            row={row}
            values={values}
            errors={errors}
            failure={failure}
            busy={busy}
            options={choices.options}
            optionsState={choices.state}
            onChange={(name, value) => {
              setValues((v) => ({ ...v, [name]: value }));
            }}
            onSubmit={submit}
            onCancel={() => {
              closeTo(row.id);
            }}
            onReload={reloadAll}
          />
        </DetailPanel>
      )}
      {row && panel.kind === 'confirm' && (
        <DetailPanel key={panel.opening} label={`Confirm change of ${config.singular}`}>
          <ConfirmStep
            config={config}
            row={row}
            busy={busy}
            failure={failure}
            errors={errors}
            reason={reason}
            onReason={config.deactivateReason === true ? setReason : undefined}
            onConfirm={() => {
              const action = row.status === 'active' ? 'deactivate' : 'reactivate';
              const needReason = action === 'deactivate' && config.deactivateReason === true;
              if (needReason) {
                const problem = reasonProblem(reason);
                if (problem !== undefined) {
                  setErrors({ reason: problem });
                  return;
                }
              }
              setErrors({});
              void write(
                () =>
                  api.transition(
                    row.id,
                    action,
                    row.row_version,
                    needReason ? reason.trim() : undefined,
                  ),
                `The ${config.singular} was ${action}d.`,
              );
            }}
            onCancel={() => {
              closeTo(row.id);
            }}
            onReload={reloadAll}
          />
        </DetailPanel>
      )}
      <MasterListView
        config={config}
        state={paged.state}
        options={choices.options}
        onOpen={(id) => {
          open((n) => ({ kind: 'detail', id, opening: n }));
        }}
        onMore={paged.more}
        loadingMore={paged.loadingMore}
        moreFailed={paged.moreFailed}
        onRetry={paged.reload}
      />
    </MasterFrame>
  );
}
