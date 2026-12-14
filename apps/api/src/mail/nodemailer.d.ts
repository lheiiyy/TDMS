// A minimal type declaration for the part of nodemailer 10 that the SMTP adapter uses (FS-17 PR 2).
// nodemailer ships no types; @types/nodemailer is not an approved dependency, so only what is used is declared.
declare module 'nodemailer' {
  export interface SmtpTransportOptions {
    host: string;
    port: number;
    secure: boolean;
    requireTLS?: boolean;
    auth?: { user: string; pass: string };
    connectionTimeout?: number;
    greetingTimeout?: number;
    socketTimeout?: number;
    disableFileAccess?: boolean;
    disableUrlAccess?: boolean;
  }

  export interface SendMailOptions {
    from: { name: string; address: string };
    to: string;
    subject: string;
    text: string;
  }

  export interface SentMessageInfo {
    messageId?: string;
  }

  export interface Transporter {
    sendMail(message: SendMailOptions): Promise<SentMessageInfo>;
    close(): void;
  }

  export function createTransport(options: SmtpTransportOptions): Transporter;
}
