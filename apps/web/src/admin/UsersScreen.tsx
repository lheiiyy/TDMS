import { useState } from 'react';
import { adminApi, type UserRow } from './client';
import { formatStamp, roleText, statusText, yesNo } from './format';
import { DetailPanel } from './DetailPanel';
import { usePaged } from './paging';
import { DataTable, LoadMore, ScreenFrame } from './ScreenFrame';
import type { LoadState } from './useLoad';

/** The detail of one user. Only the fields the API returns; no e-mail, password or token exists. */
export function UserDetail({ user, onClose }: { user: UserRow; onClose: () => void }) {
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
      <button
        type="button"
        onClick={onClose}
        className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
      >
        Close detail
      </button>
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
}: {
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
      note="Read only. Creating and deactivating users arrives with a later slice."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no users to show."
      onRetry={onRetry}
    >
      {(rows, next) => (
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
    </ScreenFrame>
  );
}

export function UsersScreen() {
  const paged = usePaged((cursor) => adminApi.users(cursor), 'users');
  // `opening` counts the presses, so pressing Open again brings the panel back into view.
  const [selected, setSelected] = useState<{ id: string; opening: number } | undefined>(undefined);
  // The list row holds every field the detail route returns, so the detail needs no second call.
  const user =
    paged.state.status === 'ready'
      ? paged.state.data.find((row) => row.id === selected?.id)
      : undefined;
  return (
    <div className="flex flex-col gap-4">
      {user && (
        <DetailPanel key={selected?.opening} label={`Detail of ${user.short_name}`}>
          <UserDetail
            user={user}
            onClose={() => {
              setSelected(undefined);
              document.getElementById(openButtonId(user.id))?.focus();
            }}
          />
        </DetailPanel>
      )}
      <UsersView
        state={paged.state}
        onSelect={(id) => {
          setSelected((last) => ({ id, opening: (last?.opening ?? 0) + 1 }));
        }}
        onMore={paged.more}
        loadingMore={paged.loadingMore}
        moreFailed={paged.moreFailed}
        onRetry={paged.reload}
      />
    </div>
  );
}
