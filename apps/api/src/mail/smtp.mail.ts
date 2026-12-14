import { createTransport, type Transporter } from 'nodemailer';
import type { configRules } from '@tdms/shared';
import { Mail, MailError, type MailMessage, type MailResult } from './mail.port.js';

/** True for the loopback names: the one place where STARTTLS is not demanded (a local test server). */
function isLoopback(host: string): boolean {
  return (
    host === 'localhost' || host === '::1' || /^127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$/.test(host)
  );
}

/**
 * The SMTP provider for MAIL_PROVIDER=smtp (FS-17 PR 2; plan docs/plan-fs-17.md, task 7), over nodemailer.
 * - MAIL_SEND_ENABLED is the real-send gate: while it is off, `send` throws MAIL_DISABLED and no transport,
 *   and so no socket, is ever created. Only Leo turns it on, on the host.
 * - A connection that is not TLS from the first byte must upgrade with STARTTLS, except to a loopback host.
 * - Every failure becomes a MailError with a safe code. The provider's own message, which can hold the
 *   host, the user or an address, is dropped here and never reaches a log, a job error or email_log.
 */
export class SmtpMail extends Mail {
  readonly provider = 'smtp' as const;
  private transport: Transporter | null = null;

  constructor(private readonly config: configRules.MailConfig) {
    super();
    if (config.smtp === null || config.fromAddress === null)
      throw new Error('SMTP settings are missing.');
  }

  async send(message: MailMessage): Promise<MailResult> {
    if (!this.config.sendEnabled) throw new MailError('MAIL_DISABLED');
    const smtp = this.config.smtp;
    const fromAddress = this.config.fromAddress;
    if (smtp === null || fromAddress === null) throw new MailError('MAIL_DISABLED');
    try {
      this.transport ??= createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        requireTLS: !smtp.secure && !isLoopback(smtp.host),
        ...(smtp.user !== null && smtp.password !== null
          ? { auth: { user: smtp.user, pass: smtp.password } }
          : {}),
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      const info = await this.transport.sendMail({
        from: { name: this.config.fromName ?? '', address: fromAddress },
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      return { providerMessageId: info.messageId ?? null };
    } catch {
      throw new MailError('MAIL_SEND_FAILED');
    }
  }
}
