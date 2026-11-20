/** Metadata key and shape shared by the endpoint decorators and the session guard (no import cycle). */
export const AUTH_ENDPOINT_KEY = 'tdms:auth-endpoint';

export interface AuthEndpointMeta {
  kind: 'public' | 'session';
  /** Session routes only: may a user with `must_change_password` call it? (me, change-password, sign-out) */
  allowWhileMustChange: boolean;
}
