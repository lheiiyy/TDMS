import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiResult } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import type { LoadState } from './useLoad';

/** The rows of every page loaded so far, in order. Pure. */
export function appendPage<T>(rows: readonly T[], next: readonly T[]): T[] {
  return [...rows, ...next];
}

/**
 * Cursor paging for a list screen (API-CONTRACT section 6.1): the first page loads when `key`
 * changes (filters), "Load more" fetches the page after the last cursor and appends it. A failed
 * "load more" keeps the rows already shown and reports `moreFailed`, except a 403, which reads the
 * capability list again and shows permission-denied.
 */
export function usePaged<T>(
  fetchPage: (cursor?: string) => Promise<ApiResult<T[]>>,
  key: string,
): {
  state: LoadState<T[]>;
  more: () => void;
  loadingMore: boolean;
  moreFailed: boolean;
  reload: () => void;
} {
  const { reportError, refreshAccess } = useAuth();
  const [state, setState] = useState<LoadState<T[]>>({ status: 'loading' });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const stateRef = useRef(state);
  stateRef.current = state;
  const generation = useRef(0);

  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;
    setState({ status: 'loading' });
    setLoadingMore(false);
    setMoreFailed(false);
    void fetchRef.current().then((result) => {
      if (mine !== generation.current) return;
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
      // The screen closed or the filters changed: a reply still on its way is not this list's any more.
      generation.current += 1;
    };
  }, [key, tick, reportError, refreshAccess]);

  const more = useCallback(() => {
    const current = stateRef.current;
    if (current.status !== 'ready' || current.nextCursor === undefined) return;
    const mine = generation.current;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchRef.current(current.nextCursor).then((result) => {
      if (mine !== generation.current) return;
      setLoadingMore(false);
      if (result.ok) {
        setState({
          status: 'ready',
          data: appendPage(current.data, result.data),
          ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
        });
        return;
      }
      reportError(result.error);
      if (result.error.status === 403) {
        // Access ended while the list was open: show permission-denied, as a first page would.
        void refreshAccess();
        setState({ status: 'error', error: result.error });
        return;
      }
      setMoreFailed(true);
    });
  }, [reportError, refreshAccess]);

  const reload = useCallback(() => {
    setTick((n) => n + 1);
  }, []);
  return { state, more, loadingMore, moreFailed, reload };
}
