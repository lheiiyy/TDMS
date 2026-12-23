import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AuthGate } from './AuthGate';
import { ChangePasswordPage } from './ChangePasswordPage';
import { employeeIdLabel } from './identity';
import { SignInPage } from './SignInPage';
import { Shell } from '../shell/Shell';
import { startSlowTimer } from './useSlowAfter';
import type { Timers } from './client';
import { AuthContext, type AuthApi } from './useAuth';
import type { SessionState } from './session';

const user = { user_id: 'USR-1', hr_employee_no: '1001', short_name: 'Ana', role_code: 'ADMIN' };
const noop = () => Promise.resolve(undefined);

function gate(state: SessionState, startingDelayMs?: number): string {
  const api: AuthApi = {
    state,
    signIn: noop,
    changePassword: () => Promise.resolve({ ok: true }),
    signOut: noop,
    retry: () => undefined,
    reportError: () => undefined,
    refreshAccess: () => Promise.resolve(),
  };
  return renderToString(
    <AuthContext.Provider value={api}>
      <AuthGate path="#/dashboard" startingDelayMs={startingDelayMs} />
    </AuthContext.Provider>,
  );
}

const STARTING = 'The server is starting. This can take up to a minute.';
const POLITE_STATUS = /role="status" aria-live="polite"|aria-live="polite" role="status"/;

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
    expect(html).toMatch(/<h1[^>]*>Set your own password<\/h1>/);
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

describe('AuthGate: slow start and unreachable (FS-16-FIX)', () => {
  it('shows only "Loading" first, in a polite status region', () => {
    const html = gate({ status: 'loading' });
    expect(html).toMatch(POLITE_STATUS);
    expect(html).toContain('Loading');
    expect(html).not.toContain(STARTING);
  });
  it('adds the starting message inside the same region once the delay has passed', () => {
    const html = gate({ status: 'loading' }, 0);
    expect(html).toMatch(
      /aria-live="polite"[^>]*>(?:(?!<\/div>).)*Loading(?:(?!<\/div>).)*The server is starting/,
    );
  });
  it('shows the retry screen with the exact text and a 44 px Try again button', () => {
    const html = gate({ status: 'unreachable' });
    expect(html).toContain('The server could not be reached. Try again in a moment.');
    expect(html).toMatch(/<p role="alert"[^>]*>The server could not be reached/);
    const button = html.match(/<button[^>]*>Try again<\/button>/)?.[0] ?? '';
    expect(button).toContain('type="button"');
    expect(button).toMatch(/\bmin-h-touch\b/);
    expect(button).toMatch(/\bmin-w-touch\b/);
    expect(html).not.toContain('Skip to main content');
    expect(html).not.toContain('Sign in');
    expect(html).not.toContain('Loading');
  });
});

describe('startSlowTimer', () => {
  function fakeTimers() {
    const pending = new Map<number, { handler: () => void; ms: number }>();
    let next = 1;
    const timers: Timers = {
      setTimeout: (handler, ms) => {
        pending.set(next, { handler, ms });
        return next++;
      },
      clearTimeout: (id) => {
        pending.delete(id as number);
      },
    };
    return { timers, pending };
  }

  it('marks the wait slow only after the 5 s delay, and not after a cancel', () => {
    const clock = fakeTimers();
    let slow = false;
    startSlowTimer(
      5_000,
      () => {
        slow = true;
      },
      clock.timers,
    );
    expect(slow).toBe(false);
    expect([...clock.pending.values()].map((t) => t.ms)).toEqual([5_000]);
    for (const timer of clock.pending.values()) timer.handler();
    expect(slow).toBe(true);

    const other = fakeTimers();
    let late = false;
    const cancel = startSlowTimer(
      5_000,
      () => {
        late = true;
      },
      other.timers,
    );
    cancel();
    expect(other.pending.size).toBe(0);
    expect(late).toBe(false);
  });
});

describe('write messages in the shell (FS-16-FIX)', () => {
  it('has an alert line for a sign-out message when signed in', () => {
    const html = renderToString(
      <Shell path="#/dashboard" account={{ shortName: 'Ana', onSignOut: noop }} />,
    );
    expect(html).toMatch(/<main[^>]*>(?:(?!<\/main>).)*<p role="alert"/);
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
  it('has an empty polite status line for the starting message while nothing is pending', () => {
    expect(html).toMatch(POLITE_STATUS);
    expect(html).not.toContain(STARTING);
  });
});

describe('ChangePasswordPage', () => {
  const html = renderToString(
    <ChangePasswordPage
      shortName="Ana"
      onChange={() => Promise.resolve({ ok: true })}
      onSignOut={noop}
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

describe('FS-15-IDENT signed-in identity', () => {
  const render = (employeeNo?: string) =>
    renderToString(
      <ChangePasswordPage
        shortName="Ana"
        employeeNo={employeeNo}
        onChange={() => Promise.resolve({ ok: true })}
        onSignOut={noop}
      />,
    );
  it('shows the name and EMP- plus the stored digits', () => {
    const html = render('1001');
    expect(html).toContain('Signed in as');
    expect(html).toContain('>Ana<');
    expect(html).toContain('EMP-1001');
  });
  it('keeps leading zeros as stored', () => {
    expect(render('000108')).toContain('EMP-000108');
  });
  it('shows the name only for an empty or missing value, without an error', () => {
    for (const html of [render(''), render(undefined)]) {
      expect(html).toContain('>Ana<');
      expect(html).not.toContain('EMP-');
    }
  });
  it('uses First sign-in as the eyebrow, so the name appears once', () => {
    const html = render('1001');
    expect(html).toContain('First sign-in');
    expect(html.match(/>Ana</g)).toHaveLength(1);
  });
  it('employeeIdLabel gives the display form', () => {
    expect(employeeIdLabel('1001')).toBe('EMP-1001');
    expect(employeeIdLabel('000108')).toBe('EMP-000108');
    expect(employeeIdLabel('')).toBeUndefined();
    expect(employeeIdLabel('  ')).toBeUndefined();
    expect(employeeIdLabel(undefined)).toBeUndefined();
  });
});
