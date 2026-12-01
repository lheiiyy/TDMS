// Session state machine (FS-16). Pure reducer; no I/O. The state holds only the signed-in user's
// public fields and a notice text: never a password, token or cookie value.
import type { SessionUser } from './client';

export type SessionState =
  | { readonly status: 'loading'; readonly notice?: string }
  | { readonly status: 'signed-out'; readonly notice?: string }
  | { readonly status: 'must-change'; readonly user: SessionUser; readonly notice?: string }
  | { readonly status: 'signed-in'; readonly user: SessionUser; readonly notice?: string };

export type SessionAction =
  | { readonly type: 'session'; readonly user: SessionUser; readonly mustChange: boolean }
  | { readonly type: 'signed-out'; readonly notice?: string }
  | { readonly type: 'password-changed' };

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
  }
}
