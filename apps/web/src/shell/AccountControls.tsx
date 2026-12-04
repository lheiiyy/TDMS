export interface Account {
  readonly shortName: string;
  /** Resolves to a message when the sign-out got no answer; the Shell shows it (FS-16-FIX). */
  readonly onSignOut: () => Promise<string | undefined>;
}

/** Up to two initials of the short name, for the avatar (decorative). */
function initials(shortName: string): string {
  const letters = shortName
    .trim()
    .split(/\s+/)
    .map((word) => [...word][0] ?? '')
    .join('');
  return [...letters].slice(0, 2).join('').toUpperCase();
}

/**
 * The signed-in person's short name and the Sign out button (FS-16), in the dark header.
 * FS-15-EXACT: the prototype's account pill (40 px, avatar, short name). The Sign out button keeps
 * a 44 px hit area inside the 40 px pill; no menu chevron is drawn because there is no menu.
 */
export function AccountControls({ account }: { account: Account }) {
  return (
    <div className="flex h-10 min-w-0 shrink items-center gap-2 rounded-[20px] bg-nav-raised pr-1.5 pl-1">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-on-accent"
      >
        {initials(account.shortName)}
      </span>
      <p
        className="max-w-[10rem] min-w-0 truncate text-[13px] font-bold text-header-ink"
        data-account-name
      >
        {account.shortName}
      </p>
      <button
        type="button"
        onClick={() => {
          void account.onSignOut();
        }}
        className="-my-0.5 min-h-touch shrink-0 rounded-[20px] px-2.5 text-[13px] font-bold text-nav-muted hover:bg-nav-raised-hover hover:text-header-ink"
      >
        Sign out
      </button>
    </div>
  );
}
