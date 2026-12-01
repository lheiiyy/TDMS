// The web API client (FS-16; PLAN section 1 layers). The only code in the web app that calls HTTP.
// It sends the session cookie with every call, sends the CSRF header on every write, unwraps the
// envelope (API-CONTRACT section 2.2) and never throws on an API or network error: it returns a
// typed result. No password, token or cookie value is kept, logged or put in an error.
import { apiBaseUrl } from '../api-base';

export interface FieldProblem {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ApiError {
  /** An envelope code (API-CONTRACT section 4), or a client-side code: NETWORK, BAD_RESPONSE. */
  readonly code: string;
  readonly status: number;
  /** AUTH_LOCKED and BUSY: seconds. */
  readonly retryAfter?: number;
  readonly fields?: readonly FieldProblem[];
}

export type ApiResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: ApiError };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  /** A JSON body. Never put it in the URL. */
  readonly body?: unknown;
  /** For tests only: replaces `fetch`. */
  readonly fetchImpl?: FetchLike;
  /** For tests only: replaces the base URL from the build variable. */
  readonly baseUrl?: string;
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
    return { ok: true, data: body.data as T };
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
  try {
    const base = options.baseUrl ?? apiBaseUrl();
    const response = await doFetch(`${base}${BASE_PATH}${path}`, init);
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    return unwrapEnvelope<T>(response.status, body);
  } catch {
    return { ok: false, error: { code: 'NETWORK', status: 0 } };
  }
}

export interface SessionUser {
  readonly user_id: string;
  readonly hr_employee_no: string;
  readonly short_name: string;
  readonly role_code: string;
}

export interface SignInData {
  readonly user: SessionUser;
  readonly must_change_password: boolean;
}

export const authApi = {
  me: (options?: RequestOptions) => request<SignInData>('GET', '/auth/me', options),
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
