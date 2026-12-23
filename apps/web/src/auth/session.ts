// Session state machine (FS-16). Pure reducer; no I/O. The state holds only the signed-in user's
// public fields and a notice text: never a password, token or cookie value.
// FS-16-FIX: `unreachable` is the start-up state when the API did not answer (a timeout, no reply or
// a gateway page, after the one automatic retry). It is never signed in and never signed out.
import type { ActingAs, Capability, SessionUser } from './client';

/** What the API said the person may do now (FS-27a). Only the PERM ids, scope kinds and the banner facts. */
export interface SessionAccess {
  readonly capabilities: readonly Capability[];
  readonly actingAs?: ActingAs;
}

export type SessionState =
  | { readonly status: 'loading'; readonly notice?: string }
  | { readonly status: 'unreachable' }
  | { readonly status: 'signed-out'; readonly notice?: string }
  | {
      readonly status: 'must-change';
      readonly user: SessionUser;
      readonly access?: SessionAccess;
      readonly notice?: string;
    }
  | {
      readonly status: 'signed-in';
      readonly user: SessionUser;
      readonly access?: SessionAccess;
      readonly notice?: string;
    };

export type SessionAction =
  | {
      /** A later `me` reply (FS-27b). */
      readonly type: 'refresh';
      readonly user: SessionUser;
      readonly mustChange: boolean;
      readonly access?: SessionAccess;
    }
  | {
      readonly type: 'session';
      readonly user: SessionUser;
      readonly mustChange: boolean;
      readonly access?: SessionAccess;
    }
  | { readonly type: 'signed-out'; readonly notice?: string }
  | { readonly type: 'password-changed' }
  | { readonly type: 'unreachable' }
  | { readonly type: 'retry' };

function accessOf(access: SessionAccess | undefined): { access?: SessionAccess } {
  return access === undefined ? {} : { access };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function capabilityOf(value: unknown): Capability | undefined {
  if (!isRecord(value) || typeof value.perm !== 'string' || typeof value.scope !== 'string') {
    return undefined;
  }
  return { perm: value.perm, scope: value.scope as Capability['scope'] };
}

function actingAsOf(value: unknown): ActingAs | undefined {
  if (!isRecord(value) || !isRecord(value.delegator)) return undefined;
  const { delegation_id: id, role, until, delegator } = value;
  if (
    typeof id !== 'string' ||
    typeof role !== 'string' ||
    typeof until !== 'string' ||
    typeof delegator.user_id !== 'string' ||
    typeof delegator.short_name !== 'string'
  ) {
    return undefined;
  }
  return {
    delegation_id: id,
    role,
    until,
    delegator: { user_id: delegator.user_id, short_name: delegator.short_name },
  };
}

/**
 * The access block of a sign-in or `me` reply; undefined when the API sent no usable capability
 * list (missing or not an array). Malformed entries are dropped, never trusted; `acting_as` that is
 * null or malformed means no banner. The web renders what the server says and decides nothing.
 */
export function accessFromReply(data: {
  readonly capabilities?: unknown;
  readonly acting_as?: unknown;
}): SessionAccess | undefined {
  if (!Array.isArray(data.capabilities)) return undefined;
  const capabilities = data.capabilities
    .map(capabilityOf)
    .filter((entry): entry is Capability => entry !== undefined);
  const actingAs = actingAsOf(data.acting_as);
  return { capabilities, ...(actingAs === undefined ? {} : { actingAs }) };
}

/** The `access` property for a session action, or nothing when the reply had no capability list. */
export function accessPart(data: Parameters<typeof accessFromReply>[0]): {
  access?: SessionAccess;
} {
  const access = accessFromReply(data);
  return access === undefined ? {} : { access };
}

export const INITIAL_SESSION: SessionState = { status: 'loading' };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'session':
      return action.mustChange
        ? { status: 'must-change', user: action.user, ...accessOf(action.access) }
        : { status: 'signed-in', user: action.user, ...accessOf(action.access) };
    case 'refresh':
      // The reply describes the session the cookie holds now, which another tab may have changed: it
      // replaces the person, the forced password change and the access together, never one of them
      // alone. Every state but signed-in ignores it (it is never a sign-in).
      return state.status === 'signed-in'
        ? sessionReducer(state, { ...action, type: 'session' })
        : state;
    case 'signed-out':
      return action.notice === undefined
        ? { status: 'signed-out' }
        : { status: 'signed-out', notice: action.notice };
    case 'password-changed':
      return state.status === 'must-change' || state.status === 'signed-in'
        ? { status: 'signed-in', user: state.user, ...accessOf(state.access) }
        : state;
    case 'unreachable':
      // Only the start-up check ends here; a person who is signed in stays signed in.
      return state.status === 'loading' ? { status: 'unreachable' } : state;
    case 'retry':
      return state.status === 'unreachable' ? { status: 'loading' } : state;
  }
}
