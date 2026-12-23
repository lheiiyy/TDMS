// Session wiring (FS-16). Calls GET /auth/me at start, exposes sign-in, change-password and
// sign-out, and maps any 401 to the signed-out state. No password, token or cookie value is kept in
// this state; the typed password lives only in the form that submits it.
// FS-16-FIX: the start-up check retries `me` once when the API does not answer, then shows the
// retry screen (`unreachable`); `retry` starts the check again. Writes are never retried here.
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { authApi, browserTimers, REQUEST_TIMEOUT_MS, type ApiError } from './client';
import { AuthContext, type AuthApi, type ChangePasswordOutcome } from './useAuth';
import { isSignedOutError, messageForError, SESSION_ENDED, validationMessages } from './errors';
import { fieldErrorsFromApi, hasErrors } from './fieldErrors';
import { createRefreshGate } from './refreshGate';
import { accessPart, INITIAL_SESSION, sessionReducer, type SessionAction } from './session';
import { checkSessionAtStart, signOutOutcome } from './startup';

/** Least time between two focus refreshes of the access block. */
const FOCUS_REFRESH_MS = 30_000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    browserTimers.setTimeout(resolve, ms);
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, dispatchAction] = useReducer(sessionReducer, INITIAL_SESSION);
  const [refreshGate] = useState(createRefreshGate);
  // Every action but a refresh starts, ends or changes the session, so a refresh in flight is stale.
  const dispatch = useCallback(
    (action: SessionAction) => {
      if (action.type !== 'refresh') refreshGate.sessionChanged();
      dispatchAction(action);
    },
    [refreshGate],
  );
  const checking = state.status === 'loading';

  const reportError = useCallback(
    (error: ApiError) => {
      if (isSignedOutError(error)) dispatch({ type: 'signed-out', notice: SESSION_ENDED });
    },
    [dispatch],
  );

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
  }, [checking, dispatch]);

  // FS-27b: capabilities and acting_as are read again on window focus (at most every 30 s) and after
  // a 403, so a delegation that ended, or a role change, shows without a reload. A failed refresh
  // keeps the access already held; a 401 returns to sign-in. The cookie is shared by every tab, so the
  // reply may name another person: it then replaces the whole session. A reply that belongs to an
  // earlier session is dropped (refreshGate).
  const lastRefresh = useRef(0);
  const refreshAccess = useCallback(async () => {
    lastRefresh.current = Date.now();
    const ticket = refreshGate.begin();
    const result = await authApi.me({ timeoutMs: REQUEST_TIMEOUT_MS });
    if (!refreshGate.accept(ticket)) return;
    if (!result.ok) {
      reportError(result.error);
      return;
    }
    dispatch({
      type: 'refresh',
      user: result.data.user,
      mustChange: result.data.must_change_password,
      ...accessPart(result.data),
    });
  }, [dispatch, refreshGate, reportError]);
  const signedIn = state.status === 'signed-in';
  useEffect(() => {
    if (!signedIn) return;
    const onFocus = () => {
      if (Date.now() - lastRefresh.current >= FOCUS_REFRESH_MS) void refreshAccess();
    };
    lastRefresh.current = Date.now();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [signedIn, refreshAccess]);

  const retry = useCallback(() => {
    dispatch({ type: 'retry' });
  }, [dispatch]);

  const signIn = useCallback(
    async (employeeNo: string, password: string) => {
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
    },
    [dispatch],
  );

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
    [dispatch, reportError],
  );

  const signOut = useCallback(async () => {
    // A 401 here (an already ended session) is treated as signed out too (API-CONTRACT section 12).
    // No answer at all (timeout, no reply, gateway page) keeps the person signed in with a message.
    const outcome = signOutOutcome(await authApi.signOut());
    if (outcome.action !== undefined) dispatch(outcome.action);
    return outcome.message;
  }, [dispatch]);

  const value = useMemo<AuthApi>(
    () => ({ state, signIn, changePassword, signOut, retry, reportError, refreshAccess }),
    [state, signIn, changePassword, signOut, retry, reportError, refreshAccess],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
