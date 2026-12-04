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
 * The responsive shell: sidebar on a desktop (lg), rail on a tablet (md), bottom bar on a phone.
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
    <div className="min-h-dvh bg-canvas text-ink md:flex">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToMain}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:flex focus:min-h-touch focus:items-center focus:rounded-lg focus:bg-surface focus:px-4 focus:font-semibold focus:text-ink"
      >
        Skip to main content
      </a>
      <Sidebar active={active} account={shown} />
      <Rail active={active} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-touch items-center justify-between gap-2 border-b border-line px-4 lg:hidden">
          <p className="text-lg font-extrabold">TDMS</p>
          {shown && <AccountControls account={shown} />}
        </header>
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-24 md:px-8 md:pb-8"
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
