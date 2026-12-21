// Session flows (FS-16-FIX), pure apart from the injected calls. The start-up session check: Asks GET /auth/me; when the API does not answer (a
// timeout, no reply, or a reply that is not a TDMS envelope such as a 502, 503 or 504 gateway page
// while the free hosting wakes up), waits RETRY_DELAY_MS and asks once more with REQUEST_TIMEOUT_MS.
// If that fails the same way, the result is `unreachable`: never signed in, never signed out. Only
// this read is retried automatically; a write (sign-in, change-password, sign-out) never is.
// Also the sign-out outcome: a sign-out the server never answered keeps the person signed in.
import {
  ME_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
  type ApiResult,
  type RequestOptions,
  type SignInData,
} from './client';
import { isSignedOutError, isUnreachableError, messageForError, SESSION_ENDED } from './errors';
import { accessPart, type SessionAction } from './session';

export interface SignOutOutcome {
  /** The session action, when the sign-out took effect. */
  readonly action?: SessionAction;
  /** The message to show, when the person stays signed in. */
  readonly message?: string;
}

/**
 * Pure: a sign-out that got no answer from the API (a timeout, no reply, a gateway page) keeps the
 * person signed in with a message, so the server cookie and the screen agree; they retry by hand.
 * Any API answer, a 401 included (API-CONTRACT section 12), signs the person out here.
 */
export function signOutOutcome(result: ApiResult<unknown>): SignOutOutcome {
  if (!result.ok && isUnreachableError(result.error)) {
    return { message: messageForError(result.error) };
  }
  return { action: { type: 'signed-out' } };
}

export type MeCall = (options?: RequestOptions) => Promise<ApiResult<SignInData>>;

/** Pure: the session action for one `me` result. */
export function actionForMe(result: ApiResult<SignInData>): SessionAction {
  if (result.ok) {
    return {
      type: 'session',
      user: result.data.user,
      mustChange: result.data.must_change_password,
      ...accessPart(result.data),
    };
  }
  const { error } = result;
  if (isUnreachableError(error)) return { type: 'unreachable' };
  // Normal first visit: no session yet, so no notice.
  if (error.code === 'AUTH_REQUIRED') return { type: 'signed-out' };
  if (isSignedOutError(error)) return { type: 'signed-out', notice: SESSION_ENDED };
  return { type: 'signed-out', notice: messageForError(error) };
}

export interface StartUpDeps {
  readonly me: MeCall;
  /** Resolves after `ms` milliseconds (injected so tests do not wait). */
  readonly wait: (ms: number) => Promise<void>;
  /** False once the screen that asked is gone; the check then stops without a retry. */
  readonly isLive?: () => boolean;
}

/** One start-up check with at most one automatic retry. Undefined when the screen is gone. */
export async function checkSessionAtStart(deps: StartUpDeps): Promise<SessionAction | undefined> {
  const isLive = deps.isLive ?? (() => true);
  const first = await deps.me({ timeoutMs: ME_TIMEOUT_MS });
  if (!isLive()) return undefined;
  const action = actionForMe(first);
  if (action.type !== 'unreachable') return action;
  await deps.wait(RETRY_DELAY_MS);
  if (!isLive()) return undefined;
  const second = await deps.me({ timeoutMs: REQUEST_TIMEOUT_MS });
  if (!isLive()) return undefined;
  return actionForMe(second);
}
