import { useState, type InputHTMLAttributes } from 'react';

const INPUT =
  'min-h-touch w-full rounded-xl border border-input-line bg-surface px-3 text-base text-ink';

/** A labelled text input. 16 px text keeps iOS Safari from zooming on focus. */
export function TextField({
  id,
  label,
  mono = false,
  ...rest
}: { id: string; label: string; mono?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-ink-secondary">
        {label}
      </label>
      <input id={id} name={id} className={mono ? `${INPUT} font-mono` : INPUT} {...rest} />
    </div>
  );
}

/** A labelled password input with a show/hide button. */
export function PasswordField({
  id,
  label,
  autoComplete,
  value,
  onChange,
  describedBy,
}: {
  id: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  value: string;
  onChange: (value: string) => void;
  describedBy?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-ink-secondary">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          name={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          required
          value={value}
          aria-describedby={describedBy}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={`${INPUT} min-w-0 flex-1`}
        />
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => {
            setShown((current) => !current);
          }}
          className="min-h-touch min-w-touch shrink-0 rounded-lg border-[1.5px] border-secondary-line bg-surface px-3 text-sm font-semibold text-secondary-ink"
        >
          {shown ? 'Hide' : 'Show'}
          <span className="sr-only"> {label.toLowerCase()}</span>
        </button>
      </div>
    </div>
  );
}

export const PRIMARY_BUTTON =
  'min-h-touch w-full rounded-xl bg-accent px-4 text-base font-extrabold text-on-accent disabled:opacity-60';
export const SECONDARY_BUTTON =
  'min-h-touch w-full rounded-xl border-[1.5px] border-secondary-line bg-surface px-4 text-base font-semibold text-secondary-ink';
