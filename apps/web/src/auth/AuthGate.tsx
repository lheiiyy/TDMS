import { Shell } from '../shell/Shell';
import { ChangePasswordPage } from './ChangePasswordPage';
import { SignInPage } from './SignInPage';
import { useAuth } from './useAuth';

/** The route guard: what renders depends only on the session state (no permission logic here). */
export function AuthGate({ path }: { path: string }) {
  const { state, signIn, changePassword, signOut } = useAuth();
  switch (state.status) {
    case 'loading':
      return (
        <main className="flex min-h-dvh items-center justify-center px-4">
          <p role="status" className="text-ink-muted">
            Loading
          </p>
        </main>
      );
    case 'signed-out':
      return <SignInPage notice={state.notice} onSignIn={signIn} />;
    case 'must-change':
      return (
        <ChangePasswordPage
          shortName={state.user.short_name}
          onChange={changePassword}
          onSignOut={signOut}
        />
      );
    case 'signed-in':
      return (
        <Shell path={path} account={{ shortName: state.user.short_name, onSignOut: signOut }} />
      );
  }
}
