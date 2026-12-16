import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { configRules } from '@tdms/shared';
import { errorClassOf } from '../observability/error-log-entry.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { PasswordResetsRepository } from '../auth/password-resets.repository.js';
import { UsersRepository } from '../auth/users.repository.js';
import { JobHandlerRegistry, type JobContext } from '../jobs/job-handler.registry.js';
import { EmailLogRepository } from './email-log.repository.js';
import { MAIL_CONFIG } from './mail.config.js';
import { MAIL_SEND_JOB, parsePasswordResetPayload } from './mail-job.js';
import { Mail, MailError, type MailErrorCode } from './mail.port.js';
import { passwordResetMail } from './password-reset.template.js';

/**
 * The mail.send job handler (FS-17; ARCHITECTURE J-07). Registered at start; it runs only when the job
 * worker runs (JOBS_WORKER_ENABLED). Per attempt: read the address from `users` (never copied into the
 * payload or a log), render the fixed template, call the Mail port, write one `email_log` row (Sent or
 * Failed with a safe code). A failed send throws, so the FS-13 retry and back-off apply; the payload,
 * which holds the raw token, is cleared when the job is Done or Failed (decision 2).
 * - provider off: MAIL_DISABLED is thrown and no email_log row is written (no provider was tried);
 * - the reset is no longer live (used, replaced or expired): nothing is sent, no row is written, the job
 *   ends Done;
 * - the user is gone, deactivated or has no address: one Failed row (MAIL_NO_RECIPIENT) and the job
 *   ends Done, because a retry cannot help.
 */
@Injectable()
export class MailSendHandler implements OnModuleInit {
  private readonly logger = new Logger('MailSend');

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly resets: PasswordResetsRepository,
    private readonly emailLog: EmailLogRepository,
    private readonly ids: IdService,
    private readonly mail: Mail,
    @Inject(MAIL_CONFIG) private readonly config: configRules.MailConfig,
  ) {}

  onModuleInit(): void {
    this.registry.register(MAIL_SEND_JOB, (ctx) => this.handle(ctx), {
      clearPayloadWhenFinished: true,
    });
  }

  async handle(ctx: JobContext): Promise<void> {
    const payload = parsePasswordResetPayload(ctx.payload);
    if (!payload) throw new MailError('MAIL_BAD_PAYLOAD');
    const provider = this.mail.provider;
    if (provider === 'off' || this.config.appBaseUrl === null) throw new MailError('MAIL_DISABLED');

    const log = (result: 'Sent' | 'Failed', errorCode: MailErrorCode | null): Promise<void> =>
      this.uow.run(async (tx) =>
        this.emailLog.append(tx, {
          id: await this.ids.allocate('EML', undefined, tx),
          toUserId: payload.user_id,
          template: payload.template,
          recordType: 'password_resets',
          recordId: payload.record_id,
          jobId: ctx.id,
          provider,
          result,
          errorCode,
        }),
      );

    // The reset may have been used, replaced or expired while the job waited: then nothing is sent.
    if (!(await this.uow.run((tx) => this.resets.isLive(tx, payload.record_id)))) return;
    const recipient = await this.uow.run((tx) => this.users.findMailRecipient(tx, payload.user_id));
    if (!recipient || recipient.status !== 'active' || !recipient.email) {
      if (recipient) await log('Failed', 'MAIL_NO_RECIPIENT');
      return;
    }
    const message = passwordResetMail(this.config.appBaseUrl, payload.token);
    try {
      await this.mail.send({ to: recipient.email, ...message });
    } catch (e) {
      const failure = e instanceof MailError ? e : new MailError('MAIL_SEND_FAILED');
      await log('Failed', failure.mailCode);
      throw failure;
    }
    // The mail has gone out: a failed log write must not fail the job, or the retry would send it twice.
    // It is still logged, once, with ids and the error class only (never the address, token or provider text).
    await log('Sent', null).catch((e: unknown) => {
      this.logger.warn(
        `Job ${ctx.id} sent ${payload.record_id} but the Sent log row failed: ${errorClassOf(e)}.`,
      );
    });
  }
}
