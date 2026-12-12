/** Metadata key and shape shared by the endpoint decorators and the guards (no import cycle). */
export const AUTH_ENDPOINT_KEY = 'tdms:auth-endpoint';

export interface AuthEndpointMeta {
  /** public: no session; session: any signed-in user; perm: a PERM id checked against the matrix (FS-18). */
  kind: 'public' | 'session' | 'perm';
  /** PERM routes only: the capability id, for example PERM-010. */
  perm?: string;
  /** Session routes only: may a user with `must_change_password` call it? (me, change-password, sign-out) */
  allowWhileMustChange: boolean;
}
