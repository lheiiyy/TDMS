// FS-27b: decides whether a reply to an access refresh (`GET /auth/me`) may still be used. Pure state,
// no I/O. A reply is dropped when a session started or ended after it was sent (it belongs to an
// earlier session), or when the reply to a later refresh was already used (it is out of date).

/** What one refresh carries from its call to its reply. */
export interface RefreshTicket {
  readonly session: number;
  readonly sequence: number;
}

export interface RefreshGate {
  /** A sign-in, a sign-out or a password change happened: every refresh in flight is out of date. */
  readonly sessionChanged: () => void;
  /** Call when the refresh is sent. */
  readonly begin: () => RefreshTicket;
  /** Call once when the reply lands; false means drop it, whether it is a success or a failure. */
  readonly accept: (ticket: RefreshTicket) => boolean;
}

export function createRefreshGate(): RefreshGate {
  let session = 0;
  let sent = 0;
  let used = 0;
  return {
    sessionChanged: () => {
      session += 1;
    },
    begin: () => {
      sent += 1;
      return { session, sequence: sent };
    },
    accept: (ticket) => {
      if (ticket.session !== session || ticket.sequence < used) return false;
      used = ticket.sequence;
      return true;
    },
  };
}
