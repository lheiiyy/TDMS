// Session wiring (FS-16). Calls GET /auth/me at start, exposes sign-in, change-password and
// sign-out, and maps any 401 to the signed-out state. No password, token or cookie value is kept in
// this state; the typed password lives only in the form that submits it.
import { useCallback, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { authApi, type ApiError } from './client';
import { AuthContext, type AuthApi, type ChangePasswordOutcome } from './useAuth';
import { isSignedOutError, messageForError, SESSION_ENDED, validationMessages } from './errors';
import { INITIAL_SESSION, sessionReducer } from './session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, INITIAL_SESSION);

  const reportError = useCallback((error: ApiError) => {
    if (isSignedOutError(error)) dispatch({ type: 'signed-out', notice: SESSION_ENDED });
  }, []);

  useEffect(() => {
    let live = true;
    void authApi.me().then((result) => {
      if (!live) return;
      if (result.ok) {
        dispatch({
          type: 'session',
          user: result.data.user,
          mustChange: result.data.must_change_password,
        });
      } else if (result.error.code === 'AUTH_REQUIRED') {
        // Normal first visit: no session yet, so no notice.
        dispatch({ type: 'signed-out' });
      } else if (isSignedOutError(result.error)) {
        dispatch({ type: 'signed-out', notice: SESSION_ENDED });
      } else {
        dispatch({ type: 'signed-out', notice: messageForError(result.error) });
      }
    });
    return () => {
      live = false;
    };
  }, []);

  const signIn = useCallback(async (employeeNo: string, password: string) => {
    const result = await authApi.signIn(employeeNo.trim(), password);
    if (result.ok) {
      dispatch({
        type: 'session',
        user: result.data.user,
        mustChange: result.data.must_change_password,
      });
      return undefined;
    }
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
      return { ok: false, message: messageForError(error), details };
    },
    [reportError],
  );

  const signOut = useCallback(async () => {
    // A 401 here (an already ended session) is treated as signed out too (API-CONTRACT section 12).
    await authApi.signOut();
    dispatch({ type: 'signed-out' });
  }, []);

  const value = useMemo<AuthApi>(
    () => ({ state, signIn, changePassword, signOut, reportError }),
    [state, signIn, changePassword, signOut, reportError],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
