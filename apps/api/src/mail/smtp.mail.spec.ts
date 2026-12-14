import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { configRules } from '@tdms/shared';
import { MailError } from './mail.port.js';
import { SmtpMail } from './smtp.mail.js';

// FS-17 PR 2, task 7: the SMTP adapter against an in-process SMTP server on 127.0.0.1. No real host,
// no real address: the names below are placeholders.
const MSG = { to: 'someone@example.test', subject: 'Subject line', text: 'Body line' };

interface Fake {
  server: Server;
  port: number;
  connections: number;
  commands: string[];
  data: string[];
}

/** A small SMTP server: accepts one message per connection; `reject` answers RCPT with 550. */
async function startServer(reject = false): Promise<Fake> {
  const fake: Fake = {
    server: createServer(),
    port: 0,
    connections: 0,
    commands: [],
    data: [],
  };
  fake.server.on('connection', (socket: Socket) => {
    fake.connections += 1;
    let inData = false;
    let buffer = '';
    let body = '';
    socket.write('220 localhost ready\r\n');
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end === -1) return;
          body += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          fake.data.push(body);
          inData = false;
          socket.write('250 2.0.0 queued as FAKE-1\r\n');
          continue;
        }
        const nl = buffer.indexOf('\r\n');
        if (nl === -1) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        fake.commands.push(line);
        const verb = line.split(' ')[0]!.toUpperCase();
        if (verb === 'EHLO') socket.write('250 localhost\r\n');
        else if (verb === 'RCPT' && reject)
          socket.write('550 5.1.1 refused for host.example.test\r\n');
        else if (verb === 'DATA') {
          inData = true;
          body = '';
          socket.write('354 go ahead\r\n');
        } else if (verb === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  fake.port = (fake.server.address() as AddressInfo).port;
  return fake;
}

function config(
  port: number,
  over: Partial<configRules.MailConfig> = {},
  host = '127.0.0.1',
): configRules.MailConfig {
  return {
    provider: 'smtp',
    sendEnabled: true,
    fromAddress: 'sender@example.test',
    fromName: 'TDMS Test',
    appBaseUrl: 'http://localhost:5173',
    smtp: { host, port, secure: false, user: null, password: null },
    ...over,
  };
}

describe('SmtpMail (FS-17 PR 2)', () => {
  let fake: Fake;
  beforeEach(async () => {
    fake = await startServer();
  });
  afterEach(async () => {
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
  });

  it('delivers one plain-text message and returns the provider message id', async () => {
    const mail = new SmtpMail(config(fake.port));
    expect(mail.provider).toBe('smtp');
    const result = await mail.send(MSG);
    expect(result.providerMessageId).toEqual(expect.any(String));
    expect(fake.commands.some((c) => /^MAIL FROM:<sender@example\.test>/i.test(c))).toBe(true);
    expect(fake.commands.some((c) => /^RCPT TO:<someone@example\.test>/i.test(c))).toBe(true);
    expect(fake.data).toHaveLength(1);
    expect(fake.data[0]).toContain('Subject: Subject line');
    expect(fake.data[0]).toContain('Body line');
    expect(fake.data[0]).toContain('TDMS Test');
  });

  it('opens no connection while MAIL_SEND_ENABLED is off and refuses with MAIL_DISABLED', async () => {
    const mail = new SmtpMail(config(fake.port, { sendEnabled: false }));
    const e = await mail.send(MSG).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(MailError);
    expect((e as MailError).mailCode).toBe('MAIL_DISABLED');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.connections).toBe(0);
  });

  it('maps a server refusal to MAIL_SEND_FAILED without the provider text, host or address', async () => {
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
    fake = await startServer(true);
    const e = await new SmtpMail(config(fake.port)).send(MSG).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(MailError);
    expect((e as MailError).mailCode).toBe('MAIL_SEND_FAILED');
    const text = `${(e as MailError).message} ${JSON.stringify(e)}`;
    expect(text).not.toContain('host.example.test');
    expect(text).not.toContain('someone@example.test');
    expect(text).not.toContain('127.0.0.1');
  });

  it('maps a refused connection to MAIL_SEND_FAILED', async () => {
    const port = fake.port;
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
    const e = await new SmtpMail(config(port)).send(MSG).catch((x: unknown) => x);
    expect((e as MailError).mailCode).toBe('MAIL_SEND_FAILED');
    expect((e as MailError).message).not.toContain(String(port));
    fake = await startServer();
  });

  it('refuses to be built without its SMTP settings', () => {
    expect(() => new SmtpMail(config(fake.port, { smtp: null }))).toThrow('SMTP settings');
  });
});
