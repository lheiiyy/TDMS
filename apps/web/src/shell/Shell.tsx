import { useState, type MouseEvent } from 'react';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { AccountControls, type Account } from './AccountControls';
import { BottomBar } from './BottomBar';
import { findItem } from './nav';
import { Rail } from './Rail';
import { Sidebar } from './Sidebar';

const MAIN_ID = 'main-content';

// The skip link moves focus without changing the hash, so the hash route stays as it is.
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById(MAIN_ID)?.focus();
}

/**
 * The responsive shell: sidebar on a desktop (lg), rail on a tablet (md, 760 px), bottom bar on a
 * phone, and the dark header with the brand and the account pill on every width (FS-15-EXACT).
 * Mock navigation only; no data, no permission logic (FS-18 adds permissions). The account block
 * (FS-16) shows the signed-in short name and the Sign out button. A sign-out that got no answer
 * shows its message in the alert line at the top of the main region (FS-16-FIX).
 */
export function Shell({ path, account }: { path: string; account?: Account }) {
  const active = findItem(path);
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
        <Sidebar active={active} />
        <Rail active={active} />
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
          <PlaceholderPage item={active} />
        </main>
      </div>
      <BottomBar active={active} />
    </div>
  );
}
