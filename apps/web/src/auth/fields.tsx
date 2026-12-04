import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from '../shell/icons';

// FS-15-EXACT: the field box carries the border (prototype: 52 px, 1.5 px, radius 13) and shows the
// focus ring with :focus-within. The input inside keeps its 3 px focus outline in a transparent
// colour (still drawn in forced-colours mode), so the visible ring is drawn once, around the box.
const FIELD_BOX =
  'flex h-[52px] items-center gap-2 rounded-[13px] border-[1.5px] bg-surface pr-1.5 pl-3.5 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus focus-within:outline-solid';
const INPUT =
  'h-full min-h-touch w-full min-w-0 flex-1 border-0 bg-transparent text-base text-ink placeholder:text-ink-muted focus-visible:outline-transparent';
const LABEL = 'text-[11.5px] font-extrabold tracking-[0.07em] text-secondary-ink uppercase';
const LEADING_ICON = 'size-5 text-input-icon';
// FS-15-EXACT2: an invalid field has the red border (--tdms-danger, #b3261e in light mode).
const BORDER_OK = 'border-input-line';
const BORDER_INVALID = 'border-danger';
const ERROR_TEXT = 'flex flex-col gap-0.5 text-[13px] font-semibold text-danger';

/** The id of the message list under an input. */
export function errorIdFor(id: string): string {
  return `${id}-error`;
}

function describedByOf(
  id: string,
  errors: string[] | undefined,
  extra?: string,
): string | undefined {
  const ids = [errors && errors.length > 0 ? errorIdFor(id) : undefined, extra].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

/** The per-field message list under an input; nothing when the field is valid. */
function FieldMessages({ id, errors }: { id: string; errors?: string[] }) {
  if (!errors || errors.length === 0) return null;
  return (
    <div id={errorIdFor(id)} className={ERROR_TEXT}>
      {errors.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </div>
  );
}

/** A labelled text input. 16 px text keeps iOS Safari from zooming on focus. */
export function TextField({
  id,
  label,
  mono = false,
  icon,
  prefix,
  errors,
  describedBy,
  ...rest
}: {
  id: string;
  label: string;
  mono?: boolean;
  icon?: string;
  /** A fixed, non-editable text drawn inside the field box before the input (FS-15-EXACT2). */
  prefix?: string;
  errors?: string[];
  describedBy?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'aria-describedby' | 'aria-invalid'>) {
  const invalid = errors !== undefined && errors.length > 0;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={`${FIELD_BOX} ${invalid ? BORDER_INVALID : BORDER_OK}`}>
        {icon ? <Icon name={icon} className={LEADING_ICON} /> : null}
        {prefix ? (
          <span
            aria-hidden="true"
            className="font-mono text-base font-semibold text-ink-secondary select-none"
          >
            {prefix}
          </span>
        ) : null}
        <input
          id={id}
          name={id}
          className={mono ? `${INPUT} font-mono uppercase` : INPUT}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedByOf(id, errors, describedBy)}
          {...rest}
        />
      </div>
      <FieldMessages id={id} errors={errors} />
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
  icon = 'lock',
  errors,
}: {
  id: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  value: string;
  onChange: (value: string) => void;
  describedBy?: string;
  icon?: string;
  errors?: string[];
}) {
  const [shown, setShown] = useState(false);
  const invalid = errors !== undefined && errors.length > 0;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className={`${FIELD_BOX} ${invalid ? BORDER_INVALID : BORDER_OK}`}>
        <Icon name={icon} className={LEADING_ICON} />
        <input
          id={id}
          name={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          required
          value={value}
          placeholder="••••••••"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedByOf(id, errors, describedBy)}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={INPUT}
        />
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => {
            setShown((current) => !current);
          }}
          className="flex size-touch shrink-0 items-center justify-center rounded-[10px] text-ink-muted hover:bg-field-hover"
        >
          <Icon name={shown ? 'visibility-off' : 'visibility'} className="size-5" />
          <span className="sr-only">
            {shown ? 'Hide' : 'Show'} {label.toLowerCase()}
          </span>
        </button>
      </div>
      <FieldMessages id={id} errors={errors} />
    </div>
  );
}

/**
 * The page frame of the sign-in and change-password screens (prototype `Login.dc.html`): the dark
 * brand panel and the form card, side by side when both fit 420 px, stacked otherwise.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))] bg-canvas text-ink">
      <div className="flex flex-col justify-between gap-7 border-r-[3px] border-accent bg-brand px-10 py-12 text-on-brand">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="size-10 shrink-0 rounded-full bg-accent shadow-[inset_-10px_-5px_0_var(--tdms-brand-shade)]"
          />
          <div className="min-w-0">
            <p className="text-lg font-extrabold">TDMS</p>
            <p className="text-xs text-nav-muted">
              Training &amp; Development · HRAD · Figaro Culinary Group
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <p className="max-w-[440px] text-[38px] leading-[1.1] font-extrabold tracking-[-0.02em] text-pretty">
            One workspace for visits, training and team development.
          </p>
          <p className="text-[15px] leading-[1.55] text-nav-copy">
            Sign in with your Employee ID. Accounts are created by the System Admin.
          </p>
        </div>
        <div aria-hidden="true" />
      </div>
      <div className="flex items-center justify-center px-5 py-8">
        <div className="flex w-full max-w-[420px] flex-col gap-4">
          <div className="flex flex-col gap-4 rounded-[22px] border border-card-line bg-surface p-7 shadow-card">
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}

/** The card header: eyebrow, heading and an optional line under it. */
export function AuthHeader({
  eyebrow,
  title,
  sub,
}: {
  eyebrow: string;
  title: string;
  sub?: string;
}) {
  return (
    <div>
      <p className="text-xs font-extrabold tracking-[0.08em] text-eyebrow uppercase">{eyebrow}</p>
      <h1 className="mt-1 text-[26px] leading-tight font-extrabold">{title}</h1>
      {sub ? <p className="mt-1.5 text-sm leading-normal text-ink-secondary">{sub}</p> : null}
    </div>
  );
}

export type MessageTone = 'error' | 'notice';

/** Classes of a message line: a red error box or a notice box with an icon; nothing when empty. */
export function messageBox(tone: MessageTone | undefined): string {
  if (tone === undefined) return '';
  const box =
    tone === 'error'
      ? 'gap-2 py-2.5 bg-danger-bg text-danger'
      : 'gap-2.5 py-[11px] bg-notice-bg text-notice-ink';
  return `flex items-start rounded-xl px-3 text-[13.5px] font-semibold ${box}`;
}

/** The icon of a message box (decorative; the text carries the message). */
export function MessageIcon({ tone }: { tone: MessageTone }) {
  return <Icon name={tone === 'error' ? 'error' : 'info'} className="size-[19px]" />;
}

/** The arrow at the end of the primary button (decorative). */
export function ButtonArrow() {
  return <Icon name="arrow-forward" className="size-5 text-accent" />;
}

export const PRIMARY_BUTTON =
  'flex h-[54px] min-h-touch w-full items-center justify-center gap-2 rounded-[14px] bg-brand px-4 text-base font-extrabold text-on-brand hover:bg-brand-hover disabled:opacity-60';
export const SECONDARY_BUTTON =
  'h-[54px] min-h-touch w-full rounded-[14px] border-[1.5px] border-secondary-line bg-surface px-4 text-base font-semibold text-secondary-ink';
