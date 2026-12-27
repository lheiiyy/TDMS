// FS-39 PR 2: small shared pieces of the People write screens (no new pattern: the existing classes).
import type { ReactNode } from 'react';
import { useCallback } from 'react';
import type { ApiError } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import { writeFailureText } from './rules';

export const BTN =
  'min-h-touch w-fit rounded-lg border border-input-line px-4 text-sm font-semibold';
export const PRIMARY =
  'min-h-touch w-fit rounded-lg bg-accent px-4 text-sm font-extrabold text-on-accent disabled:opacity-60';
export const CARD = 'flex flex-col gap-3 rounded-lg border border-card-line bg-surface p-4';

/** Reports a failed write to the session (a 401 goes to sign-in, a 403 reads the access again). */
export function useReport(): (error: ApiError) => void {
  const { reportError, refreshAccess } = useAuth();
  return useCallback(
    (error: ApiError) => {
      reportError(error);
      if (error.status === 403) void refreshAccess();
    },
    [reportError, refreshAccess],
  );
}

/** A failed write: one plain text, never the API's own message. */
export function FailureNote({ error }: { error: ApiError | undefined }) {
  if (error === undefined) return null;
  return (
    <p role="alert" className="text-sm font-semibold text-danger">
      {writeFailureText(error)}
    </p>
  );
}

export function Field({
  id,
  label,
  value,
  error,
  onChange,
  type = 'text',
  maxLength,
  locked,
}: {
  id: string;
  label: string;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
  type?: string;
  maxLength?: number;
  /** Read only while a call runs, so the value cannot differ from what was sent (it keeps focus). */
  locked?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        maxLength={maxLength}
        readOnly={locked}
        autoComplete="off"
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="min-h-touch w-full rounded-lg border border-input-line bg-surface px-3 text-base"
      />
      {error !== undefined && (
        <p id={`${id}-error`} className="text-[13px] font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function Panel({
  titleId,
  title,
  onSubmit,
  children,
}: {
  titleId: string;
  title: string;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      aria-labelledby={titleId}
      noValidate
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h2 id={titleId} className="text-lg font-extrabold">
        {title}
      </h2>
      {children}
    </form>
  );
}
