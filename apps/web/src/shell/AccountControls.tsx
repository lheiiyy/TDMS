export interface Account {
  readonly shortName: string;
  /** Resolves to a message when the sign-out got no answer; the Shell shows it (FS-16-FIX). */
  readonly onSignOut: () => Promise<string | undefined>;
}

/** The signed-in person's short name and the Sign out button (FS-16). */
export function AccountControls({ account }: { account: Account }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <p className="min-w-0 truncate text-sm text-ink-muted" data-account-name>
        {account.shortName}
      </p>
      <button
        type="button"
        onClick={() => {
          void account.onSignOut();
        }}
        className="min-h-touch shrink-0 rounded-md border border-line bg-surface px-3 text-sm text-ink"
      >
        Sign out
      </button>
    </div>
  );
}
