import { useState, type FormEvent } from 'react';
import type { ChangePasswordOutcome } from './useAuth';
import { PasswordField, PRIMARY_BUTTON, SECONDARY_BUTTON } from './fields';
import { PASSWORD_RULE_TEXT, passwordHints } from './passwordHint';

/**
 * The forced change-password screen. While the account must change its password, this is the only
 * screen reachable. The browser hint only helps; the server checks the rule again.
 */
export function ChangePasswordPage({
  shortName,
  onChange,
  onSignOut,
}: {
  shortName: string;
  onChange: (current: string, next: string) => Promise<ChangePasswordOutcome>;
  /** Resolves to a message when the sign-out got no answer (FS-16-FIX). */
  onSignOut: () => Promise<string | undefined>;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const problems = passwordHints(next, current);
    if (next !== confirm) problems.push('The new password and the confirmation do not match.');
    if (problems.length > 0) {
      setMessages(problems);
      return;
    }
    setPending(true);
    setMessages([]);
    const outcome = await onChange(current, next);
    setPending(false);
    if (!outcome.ok) {
      setCurrent('');
      setMessages(outcome.details.length > 0 ? [...outcome.details] : [outcome.message]);
    }
    // On success the session state changes and this screen is replaced.
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-8">
      <div>
        <p className="text-xs font-extrabold tracking-[0.09em] text-eyebrow uppercase">TDMS</p>
        <h1 className="text-2xl font-extrabold">Change your password</h1>
        <p className="pt-2 text-sm text-ink-secondary">
          {shortName}, you must set a new password before you continue.
        </p>
      </div>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
      >
        <div
          id="change-status"
          role="alert"
          aria-live="polite"
          className="text-sm font-semibold text-danger"
        >
          {messages.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
        <PasswordField
          id="current-password"
          label="Current password"
          autoComplete="current-password"
          value={current}
          onChange={setCurrent}
          describedBy="change-status"
        />
        <PasswordField
          id="new-password"
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={setNext}
          describedBy="change-rule change-status"
        />
        <p id="change-rule" className="text-sm text-ink-muted">
          {PASSWORD_RULE_TEXT}
        </p>
        <PasswordField
          id="confirm-password"
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={setConfirm}
          describedBy="change-status"
        />
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? 'Saving' : 'Change password'}
        </button>
        <button
          type="button"
          onClick={() => {
            void onSignOut().then((message) => {
              if (message !== undefined) setMessages([message]);
            });
          }}
          className={SECONDARY_BUTTON}
        >
          Sign out
        </button>
      </form>
    </main>
  );
}
