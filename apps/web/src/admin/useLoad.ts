import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, ApiResult } from '../auth/client';
import { useAuth } from '../auth/useAuth';

/** What a screen shows: loading, ready (with the rows) or a failed call. Empty is decided by the view. */
export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T; readonly nextCursor?: string }
  | { readonly status: 'error'; readonly error: ApiError };

/**
 * Runs `load` when `key` changes. A 401 goes to the session (back to sign-in); a 403 also reads the
 * capability list again, so a screen the API now denies stops being offered. The key is the only
 * dependency: the caller passes a stable string for the filters.
 */
export function useLoad<T>(
  load: () => Promise<ApiResult<T>>,
  key: string,
): {
  state: LoadState<T>;
  reload: () => void;
} {
  const { reportError, refreshAccess } = useAuth();
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    void loadRef.current().then((result) => {
      if (!live) return;
      if (result.ok) {
        setState({
          status: 'ready',
          data: result.data,
          ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
        });
        return;
      }
      reportError(result.error);
      if (result.error.status === 403) void refreshAccess();
      setState({ status: 'error', error: result.error });
    });
    return () => {
      live = false;
    };
  }, [key, tick, reportError, refreshAccess]);
  const reload = useCallback(() => {
    setTick((n) => n + 1);
  }, []);
  return { state, reload };
}
