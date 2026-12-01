import { useState, type FormEvent } from 'react';
import { PasswordField, PRIMARY_BUTTON, TextField } from './fields';

/**
 * The sign-in screen. The same message shows for a wrong ID and a wrong password (the API gives one
 * code). The password stays in this form's state only and is cleared after every attempt.
 */
export function SignInPage({
  notice,
  onSignIn,
}: {
  notice?: string;
  onSignIn: (employeeNo: string, password: string) => Promise<string | undefined>;
}) {
  const [employeeNo, setEmployeeNo] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(undefined);
    const message = await onSignIn(employeeNo, password);
    setPassword('');
    setPending(false);
    if (message !== undefined) setError(message);
  }

  const shown = error ?? notice;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-8">
      <div>
        <p className="text-lg font-semibold">TDMS</p>
        <h1 className="text-2xl font-semibold">Sign in</h1>
      </div>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
        noValidate={false}
      >
        <p id="sign-in-status" role="alert" aria-live="polite" className="text-sm text-ink">
          {shown ?? ''}
        </p>
        <TextField
          id="employee-id"
          label="Employee ID"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={employeeNo}
          aria-describedby="sign-in-status"
          onChange={(event) => {
            setEmployeeNo(event.target.value);
          }}
        />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          describedBy="sign-in-status"
        />
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? 'Signing in' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
