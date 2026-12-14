/** The job type of every queued mail (FS-17; ARCHITECTURE J-07). */
export const MAIL_SEND_JOB = 'mail.send';

/** The templates the mail job knows. Only the reset mail exists (FS-17). */
export const MAIL_TEMPLATES = ['PASSWORD_RESET'] as const;
export type MailTemplate = (typeof MAIL_TEMPLATES)[number];

/**
 * The payload of a PASSWORD_RESET mail job. It names the user, never the address (read at send time).
 * `token` is the raw reset token, needed for the link (Leo, issue #164, decision 2): it lives only for
 * the job's life, and the worker clears the payload when the job is Done or Failed.
 */
export interface PasswordResetMailPayload {
  template: 'PASSWORD_RESET';
  user_id: string;
  record_id: string;
  token: string;
}

const USER_RE = /^USR-[0-9]{4}$/;
const RESET_RE = /^RST-[0-9]{6}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** The payload checked field by field; null when anything is missing, extra or malformed. */
export function parsePasswordResetPayload(payload: unknown): PasswordResetMailPayload | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const keys = Object.keys(p).sort();
  if (keys.join(',') !== 'record_id,template,token,user_id') return null;
  if (p.template !== 'PASSWORD_RESET') return null;
  if (typeof p.user_id !== 'string' || !USER_RE.test(p.user_id)) return null;
  if (typeof p.record_id !== 'string' || !RESET_RE.test(p.record_id)) return null;
  if (typeof p.token !== 'string' || !TOKEN_RE.test(p.token)) return null;
  return {
    template: 'PASSWORD_RESET',
    user_id: p.user_id,
    record_id: p.record_id,
    token: p.token,
  };
}
