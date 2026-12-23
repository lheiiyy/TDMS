import { Shell } from '../shell/Shell';
import { ChangePasswordPage } from './ChangePasswordPage';
import { STARTING_MESSAGE, UNREACHABLE_MESSAGE } from './errors';
import { PRIMARY_BUTTON } from './fields';
import { SignInPage } from './SignInPage';
import { useAuth } from './useAuth';
import { useSlowAfter } from './useSlowAfter';

/**
 * The start-up check. "Loading" first; after the delay (STARTING_MESSAGE_DELAY_MS) the polite live
 * region also says the server is starting (FS-16-FIX).
 */
function LoadingScreen({ startingDelayMs }: { startingDelayMs?: number }) {
  const slow = useSlowAfter(true, startingDelayMs);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div role="status" aria-live="polite" className="flex max-w-sm flex-col gap-2 text-center">
        <p className="font-semibold text-ink-muted">Loading</p>
        {slow && <p className="text-ink-secondary">{STARTING_MESSAGE}</p>}
      </div>
    </main>
  );
}

/** The start-up check got no answer, after the one automatic retry (FS-16-FIX). */
function UnreachableScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-8">
      <h1 className="text-2xl font-extrabold">TDMS</h1>
      <p role="alert" className="text-base font-semibold text-danger">
        {UNREACHABLE_MESSAGE}
      </p>
      <button type="button" onClick={onRetry} className={`${PRIMARY_BUTTON} min-w-touch`}>
        Try again
      </button>
    </main>
  );
}

/**
 * The route guard: what renders depends only on the session state (no permission logic here).
 * `startingDelayMs` is for tests only (default STARTING_MESSAGE_DELAY_MS).
 */
export function AuthGate({ path, startingDelayMs }: { path: string; startingDelayMs?: number }) {
  const { state, signIn, changePassword, signOut, retry } = useAuth();
  switch (state.status) {
    case 'loading':
      return <LoadingScreen startingDelayMs={startingDelayMs} />;
    case 'unreachable':
      return <UnreachableScreen onRetry={retry} />;
    case 'signed-out':
      return (
        <SignInPage notice={state.notice} onSignIn={signIn} startingDelayMs={startingDelayMs} />
      );
    case 'must-change':
      return (
        <ChangePasswordPage
          shortName={state.user.short_name}
          employeeNo={state.user.hr_employee_no}
          onChange={changePassword}
          onSignOut={signOut}
        />
      );
    case 'signed-in':
      return (
        // The key drops every screen, and the rows it holds, when a refresh changes the person.
        <Shell
          key={state.user.user_id}
          path={path}
          account={{ shortName: state.user.short_name, onSignOut: signOut }}
          access={state.access}
        />
      );
  }
}
