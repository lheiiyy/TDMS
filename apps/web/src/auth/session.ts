// Session state machine (FS-16). Pure reducer; no I/O. The state holds only the signed-in user's
// public fields and a notice text: never a password, token or cookie value.
// FS-16-FIX: `unreachable` is the start-up state when the API did not answer (a timeout, no reply or
// a gateway page, after the one automatic retry). It is never signed in and never signed out.
import type { SessionUser } from './client';

export type SessionState =
  | { readonly status: 'loading'; readonly notice?: string }
  | { readonly status: 'unreachable' }
  | { readonly status: 'signed-out'; readonly notice?: string }
  | { readonly status: 'must-change'; readonly user: SessionUser; readonly notice?: string }
  | { readonly status: 'signed-in'; readonly user: SessionUser; readonly notice?: string };

export type SessionAction =
  | { readonly type: 'session'; readonly user: SessionUser; readonly mustChange: boolean }
  | { readonly type: 'signed-out'; readonly notice?: string }
  | { readonly type: 'password-changed' }
  | { readonly type: 'unreachable' }
  | { readonly type: 'retry' };

export const INITIAL_SESSION: SessionState = { status: 'loading' };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'session':
      return action.mustChange
        ? { status: 'must-change', user: action.user }
        : { status: 'signed-in', user: action.user };
    case 'signed-out':
      return action.notice === undefined
        ? { status: 'signed-out' }
        : { status: 'signed-out', notice: action.notice };
    case 'password-changed':
      return state.status === 'must-change' || state.status === 'signed-in'
        ? { status: 'signed-in', user: state.user }
        : state;
    case 'unreachable':
      // Only the start-up check ends here; a person who is signed in stays signed in.
      return state.status === 'loading' ? { status: 'unreachable' } : state;
    case 'retry':
      return state.status === 'unreachable' ? { status: 'loading' } : state;
  }
}
