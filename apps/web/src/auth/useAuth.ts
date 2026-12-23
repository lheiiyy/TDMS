import { createContext, useContext } from 'react';
import type { ApiError } from './client';
import type { FieldErrors } from './fieldErrors';
import type { SessionState } from './session';

export type ChangePasswordOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly message: string;
      readonly details: readonly string[];
      /** FS-15-EXACT2: per-field messages by input id, from a VALIDATION error. */
      readonly fields?: FieldErrors;
    };

/** A sign-in that did not succeed: a banner message, or one with per-field messages. */
export type SignInResult = string | { readonly message: string; readonly fields: FieldErrors };

export interface AuthApi {
  readonly state: SessionState;
  /** Resolves to an error (a message or per-field messages), or undefined on success. */
  readonly signIn: (employeeNo: string, password: string) => Promise<SignInResult | undefined>;
  readonly changePassword: (current: string, next: string) => Promise<ChangePasswordOutcome>;
  /** Resolves to a message when the sign-out got no answer (the person stays signed in). */
  readonly signOut: () => Promise<string | undefined>;
  /** From the retry screen (`unreachable`): checks the session again. */
  readonly retry: () => void;
  /**
   * Reads `/auth/me` again and replaces the session with the reply (FS-27b): the capability list and
   * the acting-as block, and the person when the shared cookie now belongs to someone else. Called on
   * window focus and after a 403, so a delegation or role change shows without a reload.
   */
  readonly refreshAccess: () => Promise<void>;
  /** Any later API call reports its error here; a 401 returns the person to sign-in. */
  readonly reportError: (error: ApiError) => void;
}

export const AuthContext = createContext<AuthApi | null>(null);

export function useAuth(): AuthApi {
  const value = useContext(AuthContext);
  if (value === null) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
