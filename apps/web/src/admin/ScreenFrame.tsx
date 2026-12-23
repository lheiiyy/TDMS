import type { ReactNode } from 'react';
import type { ApiError } from '../auth/client';
import { messageForError } from '../auth/errors';
import type { LoadState } from './useLoad';

export const TITLE_CLASS =
  'text-2xl leading-[1.15] font-extrabold tracking-[-0.015em] md:text-[26px] lg:text-[30px]';

export const DENIED_TEXT = 'You do not have access to this screen.';

/** The text of a failed call, from the code only (never the server's message). */
function errorText(error: ApiError): string {
  return isDenied(error) ? DENIED_TEXT : messageForError(error);
}

function isDenied(error: ApiError): boolean {
  return error.code === 'FORBIDDEN' || error.status === 403;
}

/**
 * A failed call: permission-denied for a 403 (no retry, it would be denied again), otherwise the
 * message and a retry button. `text` replaces the general message of a failure that is not a denial.
 */
export function FailedState({
  error,
  text,
  onRetry,
}: {
  error: ApiError;
  text?: string;
  onRetry?: () => void;
}) {
  const denied = isDenied(error);
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-sm font-semibold text-danger">
        {denied || text === undefined ? errorText(error) : text}
      </p>
      {denied ? (
        <p className="text-sm text-ink-secondary">
          Ask a System Admin if you think you should have it.
        </p>
      ) : (
        onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
          >
            Try again
          </button>
        )
      )}
    </div>
  );
}

/**
 * One frame for every Admin screen: the title, then the state (FS-27b item 4). Loading, error and
 * permission-denied are fixed here; an empty list shows `emptyText`; otherwise `children` render.
 */
export function ScreenFrame<T>({
  title,
  note,
  state,
  isEmpty,
  emptyText,
  onRetry,
  children,
}: {
  title: string;
  note?: string;
  state: LoadState<T>;
  isEmpty: (data: T) => boolean;
  emptyText: string;
  onRetry?: () => void;
  children: (data: T, nextCursor: string | undefined) => ReactNode;
}) {
  let body: ReactNode;
  if (state.status === 'loading') {
    body = (
      <p role="status" aria-live="polite" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  } else if (state.status === 'error') {
    body = <FailedState error={state.error} onRetry={onRetry} />;
  } else if (isEmpty(state.data)) {
    body = <p className="text-sm text-ink-secondary">{emptyText}</p>;
  } else {
    body = children(state.data, state.nextCursor);
  }
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h1 id="page-title" className={TITLE_CLASS}>
          {title}
        </h1>
        {note && <p className="text-sm text-ink-secondary">{note}</p>}
      </div>
      {body}
    </section>
  );
}

const CELL = 'px-3 py-2 text-left align-top';

/** A simple responsive table: scrolls sideways inside its own box, never the page. */
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-card-line bg-surface">
      <table className="w-full min-w-[34rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line bg-panel">
            {columns.map((name) => (
              <th key={name} scope="col" className={`${CELL} font-bold`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, index) => (
            <tr key={index} className="border-b border-line last:border-0">
              {cells.map((cell, column) => (
                <td key={column} className={CELL}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LoadMore({
  nextCursor,
  onMore,
}: {
  nextCursor: string | undefined;
  onMore: () => void;
}) {
  if (nextCursor === undefined) return null;
  return (
    <button
      type="button"
      onClick={onMore}
      className="min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold"
    >
      Load more
    </button>
  );
}
