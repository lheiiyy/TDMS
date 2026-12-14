import { errors } from '@tdms/shared';

/** One plain-text message to one address (FS-17). No HTML, no attachment. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailResult {
  /** The provider's message id, when it gives one. */
  providerMessageId: string | null;
}

/** The safe codes a send can fail with. Never a provider message, host, user or address. */
export type MailErrorCode =
  'MAIL_DISABLED' | 'MAIL_SEND_FAILED' | 'MAIL_NO_RECIPIENT' | 'MAIL_BAD_PAYLOAD';

/**
 * A failed send (FS-17). An AppError with the code EXTERNAL (API-CONTRACT section 4), so the job's
 * `last_error` keeps the safe message; `mailCode` is what `email_log.error_code` stores.
 */
export class MailError extends errors.AppError {
  constructor(readonly mailCode: MailErrorCode) {
    super('EXTERNAL', `The mail was not sent (${mailCode}).`);
    this.name = 'MailError';
  }
}

/**
 * The Mail port (FS-17, PLAN ports row 1-003). Callers depend on this class, not on a provider. The
 * provider is chosen once at startup by MAIL_PROVIDER (MailModule): `off` refuses every send, `fake`
 * keeps the messages in memory, `smtp` arrives in FS-17 PR 2.
 */
export abstract class Mail {
  /** The provider name written to `email_log.provider`. */
  abstract readonly provider: 'off' | 'fake' | 'smtp';
  /** Sends one message, or throws a MailError with a safe code. */
  abstract send(message: MailMessage): Promise<MailResult>;
}

/** MAIL_PROVIDER=off (the default): every send is refused with MAIL_DISABLED; nothing is sent. */
export class OffMail extends Mail {
  readonly provider = 'off' as const;

  send(): Promise<MailResult> {
    return Promise.reject(new MailError('MAIL_DISABLED'));
  }
}
