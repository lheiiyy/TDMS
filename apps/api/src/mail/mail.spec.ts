import { errors } from '@tdms/shared';
import { FakeMail } from './fake.mail.js';
import { mailConfigFromEnv } from './mail.config.js';
import { mailProviderFor } from './mail.module.js';
import { Mail, MailError, OffMail } from './mail.port.js';
import { SmtpMail } from './smtp.mail.js';

// FS-17 PR 1, task 3: the Mail port, the off and fake providers, the startup choice. Placeholders only.
const MSG = { to: 'someone@example.test', subject: 'Subject', text: 'Body' };

describe('Mail port (FS-17)', () => {
  it('off refuses every send with MAIL_DISABLED, an EXTERNAL AppError with a safe message', async () => {
    const mail = new OffMail();
    expect(mail.provider).toBe('off');
    const e = await mail.send().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(MailError);
    expect(e).toBeInstanceOf(errors.AppError);
    expect((e as MailError).mailCode).toBe('MAIL_DISABLED');
    expect((e as MailError).code).toBe('EXTERNAL');
    expect((e as MailError).message).toBe('The mail was not sent (MAIL_DISABLED).');
  });

  it('fake records each message and returns an id; it can be told to fail', async () => {
    const mail = new FakeMail();
    expect(mail.provider).toBe('fake');
    expect(await mail.send(MSG)).toEqual({ providerMessageId: 'fake-1' });
    mail.failNext('MAIL_SEND_FAILED');
    const e = await mail.send(MSG).catch((x: unknown) => x);
    expect((e as MailError).mailCode).toBe('MAIL_SEND_FAILED');
    expect(await mail.send({ ...MSG, subject: 'Second' })).toEqual({ providerMessageId: 'fake-2' });
    expect(mail.sent.map((m) => m.subject)).toEqual(['Subject', 'Second']);
    mail.clear();
    expect(mail.sent).toEqual([]);
  });

  it('fake keeps at most the last 50 messages', async () => {
    const mail = new FakeMail();
    for (let i = 0; i < 60; i += 1) await mail.send({ ...MSG, subject: String(i) });
    expect(mail.sent).toHaveLength(50);
    expect(mail.sent[0]!.subject).toBe('10');
  });

  it('MAIL_PROVIDER chooses the provider once: unset is off, fake is fake', () => {
    const off = mailProviderFor(mailConfigFromEnv({}));
    expect(off).toBeInstanceOf(OffMail);
    expect(off).toBeInstanceOf(Mail);
    const fake = mailProviderFor(
      mailConfigFromEnv({
        APP_ENV: 'development',
        MAIL_PROVIDER: 'fake',
        APP_BASE_URL: 'http://localhost:5173',
      }),
    );
    expect(fake).toBeInstanceOf(FakeMail);
  });

  it('a bad mail setting refuses the module start, naming the setting and never the value', () => {
    const hidden = 'placeholder-value';
    expect(() => mailConfigFromEnv({ MAIL_PROVIDER: hidden })).toThrow(/MAIL_PROVIDER NOT_ALLOWED/);
    expect(() => mailConfigFromEnv({ MAIL_PROVIDER: hidden })).not.toThrow(new RegExp(hidden));
    expect(() => mailConfigFromEnv({ MAIL_PROVIDER: 'fake' })).toThrow(/APP_BASE_URL MISSING/);
    expect(() => mailConfigFromEnv({ APP_ENV: 'test', MAIL_PROVIDER: 'smtp' })).toThrow(
      /NOT_IN_TEST/,
    );
    expect(() => mailConfigFromEnv({ MAIL_PROVIDER: 'smtp' })).toThrow(/MAIL_SMTP_HOST MISSING/);
  });

  it('smtp builds the SmtpMail provider, which sends only while MAIL_SEND_ENABLED is on', async () => {
    const config = mailConfigFromEnv({
      APP_ENV: 'development',
      MAIL_PROVIDER: 'smtp',
      APP_BASE_URL: 'http://localhost:5173',
      MAIL_FROM_ADDRESS: 'sender@example.test',
      MAIL_SMTP_HOST: '127.0.0.1',
      MAIL_SMTP_PORT: '2525',
    });
    const mail = mailProviderFor(config);
    expect(mail).toBeInstanceOf(SmtpMail);
    expect(mail.provider).toBe('smtp');
    expect(config.sendEnabled).toBe(false);
    const e = await mail.send(MSG).catch((x: unknown) => x);
    expect((e as MailError).mailCode).toBe('MAIL_DISABLED');
  });
});
