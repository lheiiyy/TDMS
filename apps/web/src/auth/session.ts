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

/** The access block of a sign-in or `me` reply; undefined when the API sent no capability list. */
export function accessFromReply(data: {
  readonly capabilities?: readonly Capability[];
  readonly acting_as?: ActingAs;
}): SessionAccess | undefined {
  if (data.capabilities === undefined) return undefined;
  return {
    capabilities: data.capabilities,
    ...(data.acting_as === undefined ? {} : { actingAs: data.acting_as }),
  };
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
