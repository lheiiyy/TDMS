import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { SessionAccess } from '../auth/session';
import { DeniedPage } from '../pages/DeniedPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { ActingBanner } from './ActingBanner';
import { AccountControls, type Account } from './AccountControls';
import { BottomBar } from './BottomBar';
import { adminScreen } from '../admin/screens';
import { ImportsScreen } from '../imports/ImportsScreen';
import { PeopleScreen } from '../people/PeopleScreen';
import { canOpen, findItem, visibleGroups } from './nav';
import { Rail } from './Rail';
import { Sidebar } from './Sidebar';

const MAIN_ID = 'main-content';

// The skip link moves focus without changing the hash, so the hash route stays as it is.
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById(MAIN_ID)?.focus();
}

/**
 * The responsive shell: the full 236 px sidebar from 760 px (md), bottom bar on a phone, and the
 * dark header with the brand and the account pill on every width (FS-15-EXACT). FS-15-EXACT2: the
 * icon rail is only the collapsed state of the sidebar toggle; that choice lives in one flag for the
 * page session (nothing is stored or remembered).
 * FS-27b: the navigation is filtered by the capability list from `/auth/me` (no role name is read),
 * a hidden screen shows the permission-denied state, and the acting-as banner shows while the API
 * reports a delegation. The API stays the authority. The account block
 * (FS-16) shows the signed-in short name and the Sign out button. A sign-out that got no answer
 * shows its message in the alert line at the top of the main region (FS-16-FIX).
 */
export function Shell({
  path,
  account,
  access,
  initialCollapsed = false,
}: {
  path: string;
  account?: Account;
  /** What the API said the person may do (FS-27b); without it the shell shows the placeholders only. */
  access?: SessionAccess;
  /** For tests only: start with the rail (the collapsed state). */
  initialCollapsed?: boolean;
}) {
  const active = findItem(path);
  const capabilities = access?.capabilities;
  const groups = visibleGroups(capabilities);
  const allowed = canOpen(active, capabilities);
  const [navCollapsed, setNavCollapsed] = useState(initialCollapsed);
  // After a toggle the pressed button leaves the page, so focus moves to its counterpart.
  const focusNav = useRef<'sidebar' | 'rail' | null>(null);
  useEffect(() => {
    if (focusNav.current === null) return;
    document.querySelector<HTMLElement>(`[data-nav-toggle="${focusNav.current}"]`)?.focus();
    focusNav.current = null;
  }, [navCollapsed]);
  const toggleNav = (collapse: boolean) => {
    focusNav.current = collapse ? 'rail' : 'sidebar';
    setNavCollapsed(collapse);
  };
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const shown: Account | undefined = account && {
    shortName: account.shortName,
    onSignOut: async () => {
      setNotice(undefined);
      const message = await account.onSignOut();
      if (message !== undefined) setNotice(message);
      return message;
    },
  };
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToMain}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:flex focus:min-h-touch focus:items-center focus:rounded-lg focus:bg-surface focus:px-4 focus:font-semibold focus:text-ink"
      >
        Skip to main content
      </a>
      <header
        data-nav-dark
        className="sticky top-0 z-20 flex h-header items-center gap-2.5 border-b-2 border-accent bg-brand px-3"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="size-[30px] shrink-0 rounded-full bg-accent shadow-[inset_-8px_-4px_0_var(--tdms-brand-shade)]"
          />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold text-on-brand">
              Training and Development Management System
            </p>
            <p className="truncate text-[11px] text-nav-muted">
              Training &amp; Development · HRAD · Figaro Culinary Group
            </p>
          </div>
        </div>
        {shown && <AccountControls account={shown} />}
      </header>
      <div className="md:flex">
        {navCollapsed ? (
          <Rail
            groups={groups}
            active={active}
            onExpand={() => {
              toggleNav(false);
            }}
          />
        ) : (
          <Sidebar
            groups={groups}
            active={active}
            onCollapse={() => {
              toggleNav(true);
            }}
          />
        )}
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="w-full min-w-0 flex-1 px-4 pt-4 pb-24 md:px-5 md:py-[18px]"
        >
          {account && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {notice ?? ''}
            </p>
          )}
          <ActingBanner actingAs={access?.actingAs} />
          {allowed ? (
            active.id === 'imports' ? (
              <ImportsScreen capabilities={capabilities} />
            ) : active.id === 'people' ? (
              <PeopleScreen capabilities={capabilities} />
            ) : (
              (adminScreen(active.id) ?? <PlaceholderPage item={active} />)
            )
          ) : (
            <DeniedPage item={active} />
          )}
        </main>
      </div>
      <BottomBar active={active} groups={groups} />
    </div>
  );
}
