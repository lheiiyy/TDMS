// Session wiring (FS-16). Calls GET /auth/me at start, exposes sign-in, change-password and
// sign-out, and maps any 401 to the signed-out state. No password, token or cookie value is kept in
// this state; the typed password lives only in the form that submits it.
// FS-16-FIX: the start-up check retries `me` once when the API does not answer, then shows the
// retry screen (`unreachable`); `retry` starts the check again. Writes are never retried here.
import { useCallback, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { authApi, browserTimers, type ApiError } from './client';
import { AuthContext, type AuthApi, type ChangePasswordOutcome } from './useAuth';
import { isSignedOutError, messageForError, SESSION_ENDED, validationMessages } from './errors';
import { fieldErrorsFromApi, hasErrors } from './fieldErrors';
import { accessPart, INITIAL_SESSION, sessionReducer } from './session';
import { checkSessionAtStart, signOutOutcome } from './startup';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    browserTimers.setTimeout(resolve, ms);
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, INITIAL_SESSION);
  const checking = state.status === 'loading';

  const reportError = useCallback((error: ApiError) => {
    if (isSignedOutError(error)) dispatch({ type: 'signed-out', notice: SESSION_ENDED });
  }, []);

  // Runs at start and after `retry` (both are the `loading` state).
  useEffect(() => {
    if (!checking) return;
    let live = true;
    void checkSessionAtStart({ me: authApi.me, wait, isLive: () => live }).then((action) => {
      if (live && action !== undefined) dispatch(action);
    });
    return () => {
      live = false;
    };
  }, [checking]);

  const retry = useCallback(() => {
    dispatch({ type: 'retry' });
  }, []);

  const signIn = useCallback(async (employeeNo: string, password: string) => {
    // Never retried automatically: a timeout returns its message and the person tries again.
    const result = await authApi.signIn(employeeNo.trim(), password);
    if (result.ok) {
      dispatch({
        type: 'session',
        user: result.data.user,
        mustChange: result.data.must_change_password,
        ...accessPart(result.data),
      });
      return undefined;
    }
    const fields = fieldErrorsFromApi(result.error, 'sign-in');
    if (hasErrors(fields)) return { message: messageForError(result.error), fields };
    return messageForError(result.error);
  }, []);

  const changePassword = useCallback(
    async (current: string, next: string): Promise<ChangePasswordOutcome> => {
      const result = await authApi.changePassword(current, next);
      if (result.ok) {
        dispatch({ type: 'password-changed' });
        return { ok: true };
      }
      const { error } = result;
      // AUTH_FAILED here is a wrong current password, not an ended session.
      if (error.code !== 'AUTH_FAILED') reportError(error);
      const details = validationMessages(error);
      const fields = fieldErrorsFromApi(error, 'change');
      return {
        ok: false,
        message: messageForError(error),
        details,
        ...(hasErrors(fields) ? { fields } : {}),
      };
    },
    [reportError],
  );

  const signOut = useCallback(async () => {
    // A 401 here (an already ended session) is treated as signed out too (API-CONTRACT section 12).
    // No answer at all (timeout, no reply, gateway page) keeps the person signed in with a message.
    const outcome = signOutOutcome(await authApi.signOut());
    if (outcome.action !== undefined) dispatch(outcome.action);
    return outcome.message;
  }, []);

  const value = useMemo<AuthApi>(
    () => ({ state, signIn, changePassword, signOut, retry, reportError }),
    [state, signIn, changePassword, signOut, retry, reportError],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
