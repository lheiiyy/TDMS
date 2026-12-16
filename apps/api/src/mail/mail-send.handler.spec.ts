import { Logger } from '@nestjs/common';
import type { configRules } from '@tdms/shared';
import { FakeMail } from './fake.mail.js';
import { MailSendHandler } from './mail-send.handler.js';

// FS-17-FOLLOWUP: a failed `Sent` log write after a send warns once and never fails the job. Placeholders only.
const ADDRESS = 'someone@example.test';
const TOKEN = 'A'.repeat(43);
const PROVIDER_TEXT = 'provider-secret-text';
const PAYLOAD = {
  template: 'PASSWORD_RESET',
  user_id: 'USR-0001',
  record_id: 'RST-000001',
  token: TOKEN,
};

describe('MailSendHandler (FS-17-FOLLOWUP)', () => {
  const realWarn = Logger.prototype.warn;
  afterEach(() => {
    Logger.prototype.warn = realWarn;
  });

  it('a failed Sent log write logs one safe warning, sends once and does not throw', async () => {
    const warned: unknown[] = [];
    Logger.prototype.warn = (message: unknown): void => {
      warned.push(message);
    };
    const mail = new FakeMail();
    const uow = { run: <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn({}) };
    const handler = new MailSendHandler(
      {} as never,
      uow as never,
      { findMailRecipient: () => Promise.resolve({ status: 'active', email: ADDRESS }) } as never,
      { isLive: () => Promise.resolve(true) } as never,
      {
        append: () => Promise.reject(new Error(`${PROVIDER_TEXT} ${ADDRESS} ${TOKEN}`)),
      } as never,
      { allocate: () => Promise.resolve('EML-2026-0001') } as never,
      mail,
      {
        appBaseUrl: 'http://localhost:5173',
        provider: 'fake',
      } as unknown as configRules.MailConfig,
    );
    const ctx = { id: 'JOB-2026-0001', payload: PAYLOAD } as never;

    await expect(handler.handle(ctx)).resolves.toBeUndefined();

    expect(mail.sent).toHaveLength(1);
    expect(warned).toHaveLength(1);
    const text = String(warned[0]);
    expect(text).toContain('JOB-2026-0001');
    expect(text).toContain('RST-000001');
    for (const hidden of [ADDRESS, TOKEN, PROVIDER_TEXT]) expect(text).not.toContain(hidden);
  });
});
