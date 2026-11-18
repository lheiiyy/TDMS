import type { MouseEvent } from 'react';
import { PlaceholderPage } from '../pages/PlaceholderPage';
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
 * Mock navigation only; no data, no API call, no permission logic (FS-18 adds permissions).
 */
export function Shell({ path }: { path: string }) {
  const active = findItem(path);
  return (
    <div className="min-h-dvh bg-canvas text-ink md:flex">
      <a
        href={`#${MAIN_ID}`}
        onClick={skipToMain}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:flex focus:min-h-touch focus:items-center focus:rounded-md focus:bg-surface focus:px-4 focus:text-ink"
      >
        Skip to main content
      </a>
      <Sidebar active={active} />
      <Rail active={active} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-touch items-center border-b border-line px-4 lg:hidden">
          <p className="text-lg font-semibold">TDMS</p>
        </header>
        <main
          id={MAIN_ID}
          tabIndex={-1}
          className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-24 md:px-8 md:pb-8"
        >
          <PlaceholderPage item={active} />
        </main>
      </div>
      <BottomBar active={active} />
    </div>
  );
}
