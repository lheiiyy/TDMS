import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AuthGate } from './AuthGate';
import { ChangePasswordPage } from './ChangePasswordPage';
import { SignInPage } from './SignInPage';
import { AuthContext, type AuthApi } from './useAuth';
import type { SessionState } from './session';

const user = { user_id: 'USR-1', hr_employee_no: '1001', short_name: 'Ana', role_code: 'ADMIN' };
const noop = () => Promise.resolve(undefined);

function gate(state: SessionState): string {
  const api: AuthApi = {
    state,
    signIn: noop,
    changePassword: () => Promise.resolve({ ok: true }),
    signOut: () => Promise.resolve(),
    reportError: () => undefined,
  };
  return renderToString(
    <AuthContext.Provider value={api}>
      <AuthGate path="#/dashboard" />
    </AuthContext.Provider>,
  );
}

/** Every <input> id has a <label for>. */
function expectLabelled(html: string) {
  const ids = [...html.matchAll(/<input[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) expect(html).toContain(`for="${id}"`);
}

describe('AuthGate', () => {
  it('shows only a loading message while the session is checked', () => {
    const html = gate({ status: 'loading' });
    expect(html).toContain('Loading');
    expect(html).not.toContain('Skip to main content');
  });
  it('shows the sign-in screen when signed out, with the session-ended notice', () => {
    const html = gate({ status: 'signed-out', notice: 'Your session has ended. Sign in again.' });
    expect(html).toMatch(/<h1[^>]*>Sign in<\/h1>/);
    expect(html).toContain('Your session has ended. Sign in again.');
    expect(html).not.toContain('Skip to main content');
  });
  it('shows only the change-password screen while a change is forced', () => {
    const html = gate({ status: 'must-change', user });
    expect(html).toMatch(/<h1[^>]*>Change your password<\/h1>/);
    expect(html).not.toContain('Skip to main content');
    expect(html).not.toContain('Main navigation');
  });
  it('shows the shell with the short name and Sign out when signed in', () => {
    const html = gate({ status: 'signed-in', user });
    expect(html).toContain('Skip to main content');
    expect(html).toContain('Ana');
    expect(html).toContain('Sign out');
  });
});

describe('SignInPage', () => {
  const html = renderToString(<SignInPage onSignIn={noop} />);
  it('labels every input and sets the mobile attributes', () => {
    expectLabelled(html);
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('autoComplete="username"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('type="password"');
  });
  it('has a live region for errors and a submit button', () => {
    expect(html).toMatch(/role="alert"[^>]*aria-live="polite"|aria-live="polite"[^>]*role="alert"/);
    expect(html).toContain('type="submit"');
  });
  it('renders no password value', () => {
    expect(html).not.toMatch(/value="[^"]+"/);
  });
});

describe('ChangePasswordPage', () => {
  const html = renderToString(
    <ChangePasswordPage
      shortName="Ana"
      onChange={() => Promise.resolve({ ok: true })}
      onSignOut={() => Promise.resolve()}
    />,
  );
  it('labels every input and uses new-password autocomplete', () => {
    expectLabelled(html);
    expect(html.match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(html).toContain('autoComplete="current-password"');
  });
  it('shows the FX-002 rule and a Sign out button', () => {
    expect(html).toContain('8 to 128 characters');
    expect(html).toContain('Sign out');
  });
});
