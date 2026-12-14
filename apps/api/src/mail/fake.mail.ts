import {
  Mail,
  MailError,
  type MailErrorCode,
  type MailMessage,
  type MailResult,
} from './mail.port.js';

/** The most messages FakeMail keeps; older ones are dropped, so memory stays bounded. */
const KEEP = 50;

/**
 * MAIL_PROVIDER=fake (FS-17): keeps the messages in memory and never opens a socket. For tests and local
 * runs only; nothing leaves the process. A test can make the next sends fail with `failNext`.
 */
export class FakeMail extends Mail {
  readonly provider = 'fake' as const;
  private readonly messages: MailMessage[] = [];
  private failures: MailErrorCode[] = [];
  private seq = 0;

  send(message: MailMessage): Promise<MailResult> {
    const failure = this.failures.shift();
    if (failure !== undefined) return Promise.reject(new MailError(failure));
    this.messages.push({ ...message });
    if (this.messages.length > KEEP) this.messages.shift();
    this.seq += 1;
    return Promise.resolve({ providerMessageId: `fake-${String(this.seq)}` });
  }

  /** The messages sent so far, oldest first (copies). */
  get sent(): readonly MailMessage[] {
    return this.messages.map((m) => ({ ...m }));
  }

  /** The next `times` sends fail with `code`. */
  failNext(code: MailErrorCode, times = 1): void {
    for (let i = 0; i < times; i += 1) this.failures.push(code);
  }

  clear(): void {
    this.messages.length = 0;
    this.failures = [];
  }
}
