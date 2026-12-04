import { useEffect, useState, type FormEvent } from 'react';
import { STARTING_MESSAGE } from './errors';
import {
  digitsOnly,
  firstInvalid,
  hasErrors,
  signInChecks,
  SIGN_IN_FIELDS,
  type FieldErrors,
} from './fieldErrors';
import {
  AuthFrame,
  AuthHeader,
  ButtonArrow,
  MessageIcon,
  messageBox,
  PasswordField,
  PRIMARY_BUTTON,
  TextField,
} from './fields';
import type { SignInResult } from './useAuth';
import { useSlowAfter } from './useSlowAfter';

/** The help line under the form. There is no reset flow yet (FS-17), so it is text, not a link. */
export const FORGOT_PASSWORD_HELP =
  'Forgot your password? Ask your System Admin for a new temporary password.';

/**
 * The sign-in screen. The same message shows for a wrong ID and a wrong password (the API gives one
 * code). The password stays in this form's state only and is cleared after every attempt.
 * FS-16-FIX: a sign-in that is still pending after the delay says the server is starting.
 * `startingDelayMs` is for tests only (default STARTING_MESSAGE_DELAY_MS).
 * FS-15-EXACT2: the Employee ID box shows a fixed `EMP-` prefix and takes digits only (the API
 * takes digits only, so the digits are what is sent); format checks run before sending and show a
 * message under the field, with red border, aria-invalid and focus on the first invalid field.
 */
export function SignInPage({
  notice,
  onSignIn,
  startingDelayMs,
}: {
  notice?: string;
  onSignIn: (employeeNo: string, password: string) => Promise<SignInResult | undefined>;
  startingDelayMs?: number;
}) {
  const [employeeNo, setEmployeeNo] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [focusRequest, setFocusRequest] = useState<{ id: string; n: number } | undefined>(
    undefined,
  );
  const slow = useSlowAfter(pending, startingDelayMs);

  useEffect(() => {
    if (focusRequest) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  function showFieldErrors(errors: FieldErrors) {
    setFieldErrors(errors);
    const first = firstInvalid(errors, SIGN_IN_FIELDS);
    if (first) setFocusRequest((previous) => ({ id: first, n: (previous?.n ?? 0) + 1 }));
  }

  function clearField(id: string) {
    setFieldErrors((previous) => (previous[id] ? { ...previous, [id]: undefined } : previous));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(undefined);
    const problems = signInChecks(employeeNo, password);
    if (hasErrors(problems)) {
      showFieldErrors(problems);
      return;
    }
    setFieldErrors({});
    setPending(true);
    const result = await onSignIn(employeeNo, password);
    setPassword('');
    setPending(false);
    if (typeof result === 'string') setError(result);
    else if (result !== undefined) {
      setError(result.message);
      showFieldErrors(result.fields);
    }
  }

  const shown = error ?? notice;
  // A real error is red; the session-ended notice is information, so it uses the notice colours.
  const tone = shown === undefined ? undefined : error === undefined ? 'notice' : 'error';
  return (
    <AuthFrame>
      <AuthHeader eyebrow="Welcome back" title="Sign in" />
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <p id="sign-in-status" role="alert" aria-live="polite" className={messageBox(tone)}>
          {tone ? <MessageIcon tone={tone} /> : null}
          {shown ?? ''}
        </p>
        <TextField
          id="employee-id"
          label="Employee ID"
          mono
          icon="badge"
          prefix="EMP-"
          placeholder="000000"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={employeeNo}
          describedBy="sign-in-status"
          errors={fieldErrors['employee-id']}
          onChange={(event) => {
            setEmployeeNo(digitsOnly(event.target.value));
            clearField('employee-id');
          }}
        />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            clearField('password');
          }}
          describedBy="sign-in-status"
          errors={fieldErrors.password}
        />
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? 'Signing in' : 'Sign in'}
          <ButtonArrow />
        </button>
        <p role="status" aria-live="polite" className="text-sm text-ink-muted">
          {slow ? STARTING_MESSAGE : ''}
        </p>
      </form>
      <p className="text-sm leading-normal text-ink-secondary">{FORGOT_PASSWORD_HELP}</p>
    </AuthFrame>
  );
}
