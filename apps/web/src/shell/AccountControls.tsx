export interface Account {
  readonly shortName: string;
  /** Resolves to a message when the sign-out got no answer; the Shell shows it (FS-16-FIX). */
  readonly onSignOut: () => Promise<string | undefined>;
}

/**
 * The signed-in person's short name and the Sign out button (FS-16). `onDark` is for the dark
 * sidebar; the top bar on a phone and a tablet is light or dark with the system setting.
 */
export function AccountControls({
  account,
  onDark = false,
}: {
  account: Account;
  onDark?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <p
        className={`min-w-0 truncate text-sm font-semibold ${onDark ? 'text-nav-ink' : 'text-ink-secondary'}`}
        data-account-name
      >
        {account.shortName}
      </p>
      <button
        type="button"
        onClick={() => {
          void account.onSignOut();
        }}
        className={`min-h-touch shrink-0 rounded-lg border-[1.5px] px-3 text-sm font-semibold ${
          onDark
            ? 'border-nav-line bg-transparent text-nav-ink hover:bg-nav-line'
            : 'border-secondary-line bg-surface text-secondary-ink'
        }`}
      >
        Sign out
      </button>
    </div>
  );
}
