import { createContext, useContext } from 'react';
import type { ApiError } from './client';
import type { SessionState } from './session';

export type ChangePasswordOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string; readonly details: readonly string[] };

export interface AuthApi {
  readonly state: SessionState;
  /** Resolves to an error message, or undefined on success. */
  readonly signIn: (employeeNo: string, password: string) => Promise<string | undefined>;
  readonly changePassword: (current: string, next: string) => Promise<ChangePasswordOutcome>;
  /** Resolves to a message when the sign-out got no answer (the person stays signed in). */
  readonly signOut: () => Promise<string | undefined>;
  /** From the retry screen (`unreachable`): checks the session again. */
  readonly retry: () => void;
  /** Any later API call reports its error here; a 401 returns the person to sign-in. */
  readonly reportError: (error: ApiError) => void;
}

export const AuthContext = createContext<AuthApi | null>(null);

export function useAuth(): AuthApi {
  const value = useContext(AuthContext);
  if (value === null) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
