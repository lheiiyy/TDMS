import { useEffect, useState, type FormEvent } from 'react';
import type { ChangePasswordOutcome } from './useAuth';
import {
  AuthFrame,
  AuthHeader,
  ButtonArrow,
  MessageIcon,
  messageBox,
  PasswordField,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from './fields';
import { employeeIdLabel, nameInitials } from './identity';
import { PASSWORD_RULE_TEXT } from './passwordHint';
import {
  changeChecks,
  CHANGE_FIELDS,
  firstInvalid,
  hasErrors,
  type FieldErrors,
} from './fieldErrors';

/**
 * The forced change-password screen. While the account must change its password, this is the only
 * screen reachable. The browser hint only helps; the server checks the rule again.
 * FS-15-EXACT2: client checks and API VALIDATION `fields` show per-field messages (red border,
 * aria-invalid, aria-describedby, focus on the first invalid field); every unmet rule is listed.
 * Other errors keep the form-level banner.
 */
export function ChangePasswordPage({
  shortName,
  employeeNo,
  onChange,
  onSignOut,
}: {
  shortName: string;
  /** The stored Employee ID digits (FS-15-IDENT); the screen shows the name only when empty. */
  employeeNo?: string;
  onChange: (current: string, next: string) => Promise<ChangePasswordOutcome>;
  /** Resolves to a message when the sign-out got no answer (FS-16-FIX). */
  onSignOut: () => Promise<string | undefined>;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [focusRequest, setFocusRequest] = useState<{ id: string; n: number } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (focusRequest) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  function showFieldErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = firstInvalid(errors, CHANGE_FIELDS);
    if (first) setFocusRequest((previous) => ({ id: first, n: (previous?.n ?? 0) + 1 }));
  }

  function clearField(id: string) {
    setFieldErrors((previous) => (previous[id] ? { ...previous, [id]: undefined } : previous));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setMessages([]);
    const problems = changeChecks(current, next, confirm);
    if (hasErrors(problems)) {
      showFieldErrors(problems);
      return;
    }
    setFieldErrors({});
    setPending(true);
    const outcome = await onChange(current, next);
    setPending(false);
    if (!outcome.ok) {
      setCurrent('');
      if (outcome.fields && hasErrors(outcome.fields)) {
        showFieldErrors(outcome.fields);
      } else {
        setMessages(outcome.details.length > 0 ? [...outcome.details] : [outcome.message]);
      }
    }
    // On success the session state changes and this screen is replaced.
  }

  const idLabel = employeeIdLabel(employeeNo);

  return (
    <AuthFrame>
      <AuthHeader
        eyebrow="First sign-in"
        title="Set your own password"
        sub="You signed in with a temporary password from the System Admin. Choose a new one to continue."
      />
      <div data-signed-in-as className="mb-4 flex items-center gap-3 rounded-xl bg-panel p-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-extrabold text-on-accent"
        >
          {nameInitials(shortName)}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-ink-muted">Signed in as</p>
          <p className="truncate text-base font-extrabold text-ink" data-signed-in-name>
            {shortName}
          </p>
          {idLabel !== undefined ? (
            <p className="font-mono text-[13px] font-semibold text-ink-secondary" data-signed-in-id>
              {idLabel}
            </p>
          ) : null}
        </div>
      </div>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <div
          id="change-status"
          role="alert"
          aria-live="polite"
          className={messageBox(messages.length > 0 ? 'error' : undefined)}
        >
          {messages.length > 0 ? <MessageIcon tone="error" /> : null}
          {messages.length > 0 ? (
            <div className="flex flex-col gap-1">
              {messages.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
          ) : null}
        </div>
        <PasswordField
          id="current-password"
          label="Current password"
          icon="key"
          autoComplete="current-password"
          value={current}
          onChange={(value) => {
            setCurrent(value);
            clearField('current-password');
          }}
          describedBy="change-status"
          errors={fieldErrors['current-password']}
        />
        <PasswordField
          id="new-password"
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={(value) => {
            setNext(value);
            clearField('new-password');
          }}
          describedBy="change-rule change-status"
          errors={fieldErrors['new-password']}
        />
        <p
          id="change-rule"
          className="rounded-xl bg-panel p-3 text-[13px] font-semibold text-ink-secondary"
        >
          {PASSWORD_RULE_TEXT}
        </p>
        <PasswordField
          id="confirm-password"
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(value) => {
            setConfirm(value);
            clearField('confirm-password');
          }}
          describedBy="change-status"
          errors={fieldErrors['confirm-password']}
        />
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? 'Saving' : 'Change password'}
          <ButtonArrow />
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
    </AuthFrame>
  );
}
