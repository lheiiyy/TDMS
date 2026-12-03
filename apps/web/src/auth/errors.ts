// Plain formal English for every API error (FS-16; API-CONTRACT section 4). The UI builds user text
// from the code, never from the server's message, so no server text or submitted value reaches the
// screen.
import type { ApiError } from './client';

export const SESSION_ENDED = 'Your session has ended. Sign in again.';
/** The retry screen, and a write that got a gateway page (or any reply that is not an envelope). */
export const UNREACHABLE_MESSAGE = 'The server could not be reached. Try again in a moment.';
/** Shown after STARTING_MESSAGE_DELAY_MS while the start-up check or a sign-in is pending. */
export const STARTING_MESSAGE = 'The server is starting. This can take up to a minute.';
export const TIMEOUT_MESSAGE = 'The request took too long. Check your connection and try again.';

/** Whole minutes, rounded up, at least 1. */
export function retryMinutes(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) return 1;
  return Math.max(1, Math.ceil(retryAfterSeconds / 60));
}

/**
 * True for the codes that mean the person is not signed in (any 401 from the API). A reply that is
 * not a TDMS envelope is not an answer from the API, so it never signs the person out.
 */
export function isSignedOutError(error: ApiError): boolean {
  if (isUnreachableError(error)) return false;
  return error.code === 'AUTH_REQUIRED' || error.code === 'SESSION_EXPIRED' || error.status === 401;
}

/**
 * True when the API did not answer: the time limit passed (TIMEOUT), no reply came (NETWORK), or the
 * reply is not a TDMS envelope (BAD_RESPONSE: a 502, 503 or 504 page of the hosting gateway while
 * the API starts, or any other foreign page). A 503 with the envelope (CONFIG_MISSING) is a real
 * API answer and is not included. Such an error never means signed in or signed out.
 */
export function isUnreachableError(error: ApiError): boolean {
  return error.code === 'TIMEOUT' || error.code === 'NETWORK' || error.code === 'BAD_RESPONSE';
}

export function messageForError(error: ApiError): string {
  switch (error.code) {
    case 'AUTH_FAILED':
      return 'The Employee ID or password is not correct.';
    case 'AUTH_LOCKED': {
      const minutes = retryMinutes(error.retryAfter);
      return `Too many attempts. Try again in ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}.`;
    }
    case 'AUTH_REQUIRED':
    case 'SESSION_EXPIRED':
      return SESSION_ENDED;
    case 'FORBIDDEN':
      return 'You are not allowed to do this.';
    case 'CONFLICT':
      return 'This record was changed by someone else. Reload and try again.';
    case 'VALIDATION':
      return 'Check the highlighted entries and try again.';
    case 'CONFIG_MISSING':
      return 'The service is not ready. Try again later.';
    case 'NETWORK':
      return 'The server could not be reached.';
    case 'TIMEOUT':
      return TIMEOUT_MESSAGE;
    case 'BAD_RESPONSE':
      return UNREACHABLE_MESSAGE;
    default:
      if (error.status === 503) return 'The service is not ready. Try again later.';
      return 'Something went wrong. Try again.';
  }
}

/**
 * Messages for a VALIDATION error, one per field problem. Only the fixed password hints below are
 * shown; the server's own message text is not displayed.
 */
export function validationMessages(error: ApiError): string[] {
  if (error.code !== 'VALIDATION') return [];
  const out: string[] = [];
  for (const field of error.fields ?? []) {
    switch (field.code) {
      case 'TOO_SHORT':
        out.push('The new password is too short.');
        break;
      case 'TOO_LONG':
        out.push('The new password is too long.');
        break;
      case 'NEEDS_LETTER':
        out.push('The new password must contain a letter.');
        break;
      case 'NEEDS_DIGIT':
        out.push('The new password must contain a number.');
        break;
      case 'SAME_AS_CURRENT':
        out.push('The new password must be different from the current password.');
        break;
      case 'REQUIRED':
        out.push('Fill in every field.');
        break;
      default:
        out.push('One entry is not valid.');
    }
  }
  return [...new Set(out)];
}
