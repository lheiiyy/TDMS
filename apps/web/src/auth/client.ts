// The web API client (FS-16; PLAN section 1 layers). The only code in the web app that calls HTTP.
// It sends the session cookie with every call, sends the CSRF header on every write, unwraps the
// envelope (API-CONTRACT section 2.2) and never throws on an API or network error: it returns a
// typed result. No password, token or cookie value is kept, logged or put in an error.
// FS-16-FIX: every call has a time limit; when it passes, the call is aborted and returns TIMEOUT.
import { apiBaseUrl } from '../api-base';

/**
 * Time limit of the start-up `GET /auth/me` check. Staging runs on free hosting: a cold start of
 * the API plus a wake-up of the database takes about 60 s, so 90 s leaves a margin without hanging
 * forever.
 */
export const ME_TIMEOUT_MS = 90_000;
/**
 * Time limit of every other call (and of the automatic retry of `me`). By then the server is awake,
 * and 30 s is far longer than any normal reply.
 */
export const REQUEST_TIMEOUT_MS = 30_000;
/** "The server is starting" shows after 5 s: long enough to stay hidden on a normal, fast reply. */
export const STARTING_MESSAGE_DELAY_MS = 5_000;
/**
 * Wait before the one automatic retry of the start-up `me` check (also after a network failure),
 * so a server that is still starting gets a moment and the retry is not sent at once.
 */
export const RETRY_DELAY_MS = 3_000;

/** The timer functions a call uses. Tests inject a fake one; nothing really waits. */
export interface Timers {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const browserTimers: Timers = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (id) => {
    globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>);
  },
};

export interface FieldProblem {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ApiError {
  /**
   * An envelope code (API-CONTRACT section 4), or a client-side code: NETWORK (no reply),
   * TIMEOUT (the time limit passed; status 0) or BAD_RESPONSE (a reply that is not a TDMS envelope).
   */
  readonly code: string;
  readonly status: number;
  /** AUTH_LOCKED and BUSY: seconds. */
  readonly retryAfter?: number;
  readonly fields?: readonly FieldProblem[];
}

export type ApiResult<T> =
  | {
      readonly ok: true;
      readonly data: T;
      /** FS-27b: the cursor of the next page of a list (`meta.page.next_cursor`); absent otherwise. */
      readonly nextCursor?: string;
    }
  | { readonly ok: false; readonly error: ApiError };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  /** A JSON body. Never put it in the URL. */
  readonly body?: unknown;
  /** For tests only: replaces `fetch`. */
  readonly fetchImpl?: FetchLike;
  /** For tests only: replaces the base URL from the build variable. */
  readonly baseUrl?: string;
  /** The time limit of this call in milliseconds (default REQUEST_TIMEOUT_MS). */
  readonly timeoutMs?: number;
  /** For tests only: replaces the browser timers. */
  readonly timers?: Timers;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const BASE_PATH = '/api/v1';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldsOf(value: unknown): FieldProblem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: FieldProblem[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.path === 'string' &&
      typeof entry.code === 'string' &&
      typeof entry.message === 'string'
    ) {
      out.push({ path: entry.path, code: entry.code, message: entry.message });
    }
  }
  return out;
}

/** Pure: turn a parsed response body and its HTTP status into a typed result. */
export function unwrapEnvelope<T>(status: number, body: unknown): ApiResult<T> {
  if (isRecord(body) && body.ok === true && 'data' in body) {
    const page = isRecord(body.meta) && isRecord(body.meta.page) ? body.meta.page : undefined;
    const next = page !== undefined && typeof page.next_cursor === 'string' ? page.next_cursor : '';
    return next === ''
      ? { ok: true, data: body.data as T }
      : { ok: true, data: body.data as T, nextCursor: next };
  }
  if (isRecord(body) && body.ok === false && isRecord(body.error)) {
    const error = body.error;
    if (typeof error.code === 'string' && error.code !== '') {
      const retryAfter =
        typeof error.retry_after === 'number' && Number.isFinite(error.retry_after)
          ? error.retry_after
          : undefined;
      const fields = fieldsOf(error.fields);
      return {
        ok: false,
        error: {
          code: error.code,
          status,
          ...(retryAfter === undefined ? {} : { retryAfter }),
          ...(fields === undefined ? {} : { fields }),
        },
      };
    }
  }
  // Not an envelope (a proxy page, an HTML error, an unknown shape): a safe generic error.
  return { ok: false, error: { code: 'BAD_RESPONSE', status } };
}

/** One API call. `path` starts with `/` and is relative to `/api/v1`, for example `/auth/me`. */
export async function request<T>(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResult<T>> {
  const upper = method.toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method: upper, headers, credentials: 'include' };
  if (WRITE_METHODS.has(upper)) headers['X-TDMS-CSRF'] = '1';
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const doFetch: FetchLike = options.fetchImpl ?? ((input, i) => fetch(input, i));
  const timers = options.timers ?? browserTimers;
  const controller = new AbortController();
  init.signal = controller.signal;
  let timedOut = false;
  const timer = timers.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    const base = options.baseUrl ?? apiBaseUrl();
    const response = await doFetch(`${base}${BASE_PATH}${path}`, init);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    if (timedOut) return { ok: false, error: { code: 'TIMEOUT', status: 0 } };
    return unwrapEnvelope<T>(response.status, body);
  } catch {
    return { ok: false, error: { code: timedOut ? 'TIMEOUT' : 'NETWORK', status: 0 } };
  } finally {
    timers.clearTimeout(timer);
  }
}

export interface SessionUser {
  readonly user_id: string;
  readonly hr_employee_no: string;
  readonly short_name: string;
  readonly role_code: string;
}

/** One PERM id the user may use now, with the widest scope kind (FS-27a; API-CONTRACT section 12). */
export interface Capability {
  readonly perm: string;
  readonly scope: 'own' | 'stores' | 'brand' | 'all';
}

/** The delegation in force, as the API states it (FS-27a). The web never decides this itself. */
export interface ActingAs {
  readonly delegation_id: string;
  readonly role: string;
  readonly delegator: { readonly user_id: string; readonly short_name: string };
  readonly until: string;
}

export interface SignInData {
  readonly user: SessionUser;
  readonly must_change_password: boolean;
  /** FS-27a additive block; absent from an older API reply. */
  readonly capabilities?: readonly Capability[];
  readonly scope?: string | null;
  readonly flags?: { readonly execom_officer?: boolean };
  readonly acting_as?: ActingAs;
}

export const authApi = {
  /** The start-up session check: ME_TIMEOUT_MS unless the caller sets `timeoutMs`. */
  me: (options?: RequestOptions) =>
    request<SignInData>('GET', '/auth/me', { timeoutMs: ME_TIMEOUT_MS, ...options }),
  signIn: (hrEmployeeNo: string, password: string, options?: RequestOptions) =>
    request<SignInData>('POST', '/auth/sign-in', {
      ...options,
      body: { hr_employee_no: hrEmployeeNo, password },
    }),
  signOut: (options?: RequestOptions) =>
    request<{ signed_out: boolean }>('POST', '/auth/sign-out', options),
  changePassword: (currentPassword: string, newPassword: string, options?: RequestOptions) =>
    request<{ changed: boolean; must_change_password: boolean }>('POST', '/auth/change-password', {
      ...options,
      body: { current_password: currentPassword, new_password: newPassword },
    }),
};
