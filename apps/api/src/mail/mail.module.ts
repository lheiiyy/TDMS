import { Module } from '@nestjs/common';
import type { configRules } from '@tdms/shared';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { EmailLogRepository } from './email-log.repository.js';
import { FakeMail } from './fake.mail.js';
import { MailSendHandler } from './mail-send.handler.js';
import { MAIL_CONFIG, mailConfigFromEnv } from './mail.config.js';
import { Mail, OffMail } from './mail.port.js';

/** The provider for MAIL_PROVIDER: off (default) or fake. smtp is refused at startup until FS-17 PR 2. */
export function mailProviderFor(config: configRules.MailConfig): Mail {
  if (config.provider === 'fake') return new FakeMail();
  if (config.provider === 'off') return new OffMail();
  throw new Error('MAIL_PROVIDER smtp is not available in this build.');
}

/**
 * The Mail port and its provider (FS-17; plan docs/plan-fs-17.md, tasks 3 and 5). The provider is chosen
 * once, when the module starts, from the checked mail settings. The mail.send job handler registers
 * itself with the FS-13 queue at start; it runs only when the job worker runs.
 */
@Module({
  imports: [DatabaseModule, JobsModule, AuthModule],
  providers: [
    { provide: MAIL_CONFIG, useFactory: () => mailConfigFromEnv() },
    { provide: Mail, useFactory: mailProviderFor, inject: [MAIL_CONFIG] },
    EmailLogRepository,
    MailSendHandler,
  ],
  exports: [Mail, MAIL_CONFIG],
})
export class MailModule {}
