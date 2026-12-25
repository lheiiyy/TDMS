import { useState, type ReactNode } from 'react';
import { useAuth } from '../auth/useAuth';
import { canSee, PERM } from '../shell/capabilities';
import { adminApi, type UserRow } from './client';
import { CreateUserForm, RoleForm, StatusForm, TemporaryPasswordPanel } from './UserActions';
import {
  checkCreate,
  createBody,
  reasonProblem,
  serverProblems,
  withoutProblem,
  type CreateValues,
  type FormProblems,
} from './userForms';
import type { ApiError } from '../auth/client';
import { formatStamp, roleText, statusText, yesNo } from './format';
import { DetailPanel } from './DetailPanel';
import { usePaged } from './paging';
import { DataTable, LoadMore, ScreenFrame } from './ScreenFrame';
import type { LoadState } from './useLoad';

const ACTION_BUTTON =
  'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';

/** The write buttons of the detail; a missing handler hides its button. */
export interface UserDetailActions {
  readonly onRole?: () => void;
  readonly onDeactivate?: () => void;
  readonly onReactivate?: () => void;
}

/** The detail of one user. Only the fields the API returns; no e-mail, password or token exists. */
export function UserDetail({
  user,
  onClose,
  actions = {},
}: {
  user: UserRow;
  onClose: () => void;
  actions?: UserDetailActions;
}) {
  const rows: [string, string][] = [
    ['Employee ID', user.hr_employee_no],
    ['Name', user.short_name],
    ['Role', roleText(user.role_code)],
    ['Status', statusText(user.status)],
    ['Executive Committee officer', yesNo(user.execom_officer)],
    ['Must change password', yesNo(user.must_change_password)],
    ['Last sign-in', formatStamp(user.last_login_at)],
    ['Created', formatStamp(user.created_at)],
    ['Updated', formatStamp(user.updated_at)],
  ];
  return (
    <section
      aria-labelledby="user-detail-title"
      className="flex flex-col gap-2 rounded-lg border border-card-line bg-surface p-4"
    >
      <h2 id="user-detail-title" className="text-lg font-extrabold">
        {user.short_name}
      </h2>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[14rem_1fr]">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="font-semibold text-ink-secondary">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {actions.onRole && (
          <button type="button" onClick={actions.onRole} className={ACTION_BUTTON}>
            Change role
          </button>
        )}
        {actions.onDeactivate && (
          <button type="button" onClick={actions.onDeactivate} className={ACTION_BUTTON}>
            Deactivate
          </button>
        )}
        {actions.onReactivate && (
          <button type="button" onClick={actions.onReactivate} className={ACTION_BUTTON}>
            Reactivate
          </button>
        )}
        <button type="button" onClick={onClose} className={ACTION_BUTTON}>
          Close detail
        </button>
      </div>
    </section>
  );
}

/** The Open button of a row; it gets the focus back when the detail closes. */
function openButtonId(userId: string): string {
  return `open-${userId}`;
}

export function UsersView({
  state,
  onSelect,
  onMore,
  loadingMore,
  moreFailed,
  onRetry,
  toolbar,
  notice,
  locked = false,
}: {
  toolbar?: ReactNode;
  notice?: string;
  /** While a temporary password is open: no toolbar and no list, so no action can replace it. */
  locked?: boolean;
  state: LoadState<UserRow[]>;
  onSelect: (id: string) => void;
  onMore: () => void;
  loadingMore: boolean;
  moreFailed: boolean;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Users"
      note="Create users, change roles, and deactivate or reactivate users. A role or status change needs a reason. Every change is audited."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no users to show."
      onRetry={onRetry}
    >
      {(rows, next) => (
        <>
          {!locked && toolbar}
          <p role="status" aria-live="polite" className="text-sm font-semibold text-success">
            {notice ?? ''}
          </p>
          {locked ? (
            <p className="text-sm text-ink-secondary">
              The list is shown again after you close the temporary password.
            </p>
          ) : (
            <>
              <DataTable
                caption="Users"
                columns={['Employee ID', 'Name', 'Role', 'Status', 'Last sign-in', '']}
                rows={rows.map((user) => [
                  user.hr_employee_no,
                  user.short_name,
                  roleText(user.role_code),
                  statusText(user.status),
                  formatStamp(user.last_login_at),
                  <button
                    key="open"
                    id={openButtonId(user.id)}
                    type="button"
                    onClick={() => {
                      onSelect(user.id);
                    }}
                    aria-label={`Open ${user.short_name}`}
                    className="min-h-touch min-w-touch rounded-lg border border-input-line px-3 text-sm font-semibold"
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
                <LoadMore nextCursor={next} onMore={onMore} />
              )}
            </>
          )}
        </>
      )}
    </ScreenFrame>
  );
}

type Panel =
  | { readonly kind: 'none' }
  | { readonly kind: 'detail'; readonly id: string; readonly opening: number }
  | { readonly kind: 'create'; readonly opening: number }
  | { readonly kind: 'role'; readonly id: string; readonly opening: number }
  | { readonly kind: 'status'; readonly id: string; readonly opening: number };

const EMPTY_CREATE: CreateValues = {
  hr_employee_no: '',
  short_name: '',
  role_code: '',
  reason: '',
};

export function UsersScreen() {
  const { state: session, reportError, refreshAccess } = useAuth();
  const me = session.status === 'signed-in' ? session.user.user_id : undefined;
  const capabilities = session.status === 'signed-in' ? session.access?.capabilities : undefined;
  const mayWrite = canSee(capabilities, PERM.users);
  const mayDeactivate = canSee(capabilities, 'PERM-115');
  const paged = usePaged((cursor) => adminApi.users(cursor), 'users');
  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [create, setCreate] = useState<CreateValues>(EMPTY_CREATE);
  const [role, setRole] = useState('');
  const [reason, setReason] = useState('');
  const [problems, setProblems] = useState<FormProblems>({});
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  // The one-time temporary password lives only here; closing its panel drops it.
  const [issued, setIssued] = useState<{ name: string; password: string } | undefined>(undefined);

  const rows = paged.state.status === 'ready' ? paged.state.data : [];
  const user =
    panel.kind === 'none' || panel.kind === 'create'
      ? undefined
      : rows.find((r) => r.id === panel.id);
  const opening = (last: Panel) => (last.kind === 'none' ? 1 : last.opening + 1);

  const reset = () => {
    setProblems({});
    setFailure(undefined);
    setReason('');
    setRole('');
  };
  /** A changed field loses its message; the general "check the entries" line goes with the last one. */
  const clearProblem = (name: string) => {
    if (problems[name] === undefined) return;
    const rest = withoutProblem(problems, name);
    setProblems(rest);
    if (Object.keys(rest).length === 0 && failure?.code === 'VALIDATION') setFailure(undefined);
  };
  const changeRoleValue = (value: string) => {
    setRole(value);
    clearProblem('role_code');
  };
  const changeReason = (value: string) => {
    setReason(value);
    clearProblem('reason');
  };
  const closeTo = (focusId?: string) => {
    setPanel({ kind: 'none' });
    reset();
    if (focusId !== undefined) document.getElementById(openButtonId(focusId))?.focus();
  };

  /** Runs one write. Success reloads the list; a failure stays in the panel. */
  const write = async <T,>(
    call: () => Promise<import('../auth/client').ApiResult<T>>,
    done: (data: T) => void,
  ) => {
    setBusy(true);
    setFailure(undefined);
    const result = await call();
    setBusy(false);
    if (result.ok) {
      done(result.data);
      paged.reload();
      return;
    }
    reportError(result.error);
    if (result.error.status === 403) void refreshAccess();
    setFailure(result.error);
    setProblems(serverProblems(result.error));
  };

  const submitCreate = () => {
    const found = checkCreate(create);
    if (Object.keys(found).length > 0) {
      setProblems(found);
      return;
    }
    setProblems({});
    void write(
      () => adminApi.createUser(createBody(create)),
      (data) => {
        setIssued({ name: data.short_name, password: data.temporary_password });
        setCreate(EMPTY_CREATE);
        setPanel({ kind: 'none' });
        setNotice(undefined);
      },
    );
  };
  const submitRole = (target: UserRow) => {
    const found: Record<string, string> = {};
    if (role === '') found.role_code = 'Choose a role.';
    const r = reasonProblem(reason);
    if (r !== undefined) found.reason = r;
    if (Object.keys(found).length > 0) {
      setProblems(found);
      return;
    }
    setProblems({});
    void write(
      () =>
        adminApi.changeRole(target.id, {
          role_code: role,
          reason: reason.trim(),
          row_version: target.row_version,
        }),
      () => {
        closeTo(target.id);
        setNotice(`The role of ${target.short_name} was changed.`);
      },
    );
  };
  const submitStatus = (target: UserRow) => {
    const deactivating = target.status === 'active';
    const r = reasonProblem(reason);
    if (r !== undefined) {
      setProblems({ reason: r });
      return;
    }
    setProblems({});
    void write(
      () =>
        adminApi.setStatus(target.id, {
          status: deactivating ? 'deactivated' : 'active',
          reason: reason.trim(),
          row_version: target.row_version,
        }),
      () => {
        closeTo(target.id);
        setNotice(`${target.short_name} was ${deactivating ? 'deactivated' : 'reactivated'}.`);
      },
    );
  };

  const toolbar = mayWrite ? (
    <div>
      <button
        type="button"
        onClick={() => {
          reset();
          setNotice(undefined);
          setPanel((last) => ({ kind: 'create', opening: opening(last) }));
        }}
        className="min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent"
      >
        New user
      </button>
    </div>
  ) : undefined;

  const isSelf = user !== undefined && user.id === me;
  const detailActions: UserDetailActions =
    user === undefined || !mayWrite
      ? {}
      : {
          ...(isSelf || user.status !== 'active'
            ? {}
            : {
                onRole: () => {
                  reset();
                  setPanel((last) => ({ kind: 'role', id: user.id, opening: opening(last) }));
                },
              }),
          ...(isSelf || user.status !== 'active' || !mayDeactivate
            ? {}
            : {
                onDeactivate: () => {
                  reset();
                  setPanel((last) => ({ kind: 'status', id: user.id, opening: opening(last) }));
                },
              }),
          ...(user.status === 'active'
            ? {}
            : {
                onReactivate: () => {
                  reset();
                  setPanel((last) => ({ kind: 'status', id: user.id, opening: opening(last) }));
                },
              }),
        };

  return (
    <div className="flex flex-col gap-4">
      {issued && (
        <DetailPanel key="issued" label="Temporary password">
          <TemporaryPasswordPanel
            name={issued.name}
            password={issued.password}
            onDone={() => {
              setIssued(undefined);
              setNotice(`${issued.name} was created.`);
            }}
          />
        </DetailPanel>
      )}
      {panel.kind === 'create' && (
        <DetailPanel key={panel.opening} label="New user">
          <CreateUserForm
            values={create}
            problems={problems}
            failure={failure}
            busy={busy}
            onChange={(name, value) => {
              setCreate((v) => ({ ...v, [name]: value }));
              clearProblem(name);
            }}
            onSubmit={submitCreate}
            onCancel={() => {
              closeTo();
            }}
            onReload={() => {
              closeTo();
              paged.reload();
            }}
          />
        </DetailPanel>
      )}
      {user && panel.kind === 'role' && (
        <DetailPanel key={panel.opening} label={`Change role of ${user.short_name}`}>
          <RoleForm
            name={user.short_name}
            currentRole={user.role_code}
            role={role}
            reason={reason}
            problems={problems}
            failure={failure}
            busy={busy}
            onRole={changeRoleValue}
            onReason={changeReason}
            onSubmit={() => {
              submitRole(user);
            }}
            onCancel={() => {
              closeTo(user.id);
            }}
            onReload={() => {
              closeTo();
              paged.reload();
            }}
          />
        </DetailPanel>
      )}
      {user && panel.kind === 'status' && (
        <DetailPanel key={panel.opening} label={`Change status of ${user.short_name}`}>
          <StatusForm
            name={user.short_name}
            deactivate={user.status === 'active'}
            reason={reason}
            problems={problems}
            failure={failure}
            busy={busy}
            onReason={changeReason}
            onSubmit={() => {
              submitStatus(user);
            }}
            onCancel={() => {
              closeTo(user.id);
            }}
            onReload={() => {
              closeTo();
              paged.reload();
            }}
          />
        </DetailPanel>
      )}
      {user && panel.kind === 'detail' && (
        <DetailPanel key={panel.opening} label={`Detail of ${user.short_name}`}>
          <UserDetail
            user={user}
            actions={detailActions}
            onClose={() => {
              closeTo(user.id);
            }}
          />
        </DetailPanel>
      )}
      <UsersView
        state={paged.state}
        toolbar={toolbar}
        notice={notice}
        locked={issued !== undefined}
        onSelect={(id) => {
          reset();
          setNotice(undefined);
          setPanel((last) => ({ kind: 'detail', id, opening: opening(last) }));
        }}
        onMore={paged.more}
        loadingMore={paged.loadingMore}
        moreFailed={paged.moreFailed}
        onRetry={paged.reload}
      />
    </div>
  );
}
