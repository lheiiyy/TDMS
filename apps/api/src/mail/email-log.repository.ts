import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../database/transaction.js';

/** One send attempt (DATA-MODEL ENT-007). No address, token, link or body: they are never stored. */
export interface EmailLogEntry {
  id: string;
  toUserId: string;
  template: string;
  recordType: string | null;
  recordId: string | null;
  /** The jobs.id of the mail.send job, as text (bigint). */
  jobId: string | null;
  provider: 'fake' | 'smtp';
  result: 'Sent' | 'Failed';
  /** A safe code (MailErrorCode) for a failed attempt; null when sent. */
  errorCode: string | null;
}

/** The only SQL on `email_log` (FS-17; layers). Append only: there is no update or delete method. */
@Injectable()
export class EmailLogRepository {
  async append(tx: Transaction, e: EmailLogEntry): Promise<void> {
    assertTransaction(tx, 'EmailLogRepository.append');
    await tx.$executeRaw`
      insert into email_log
        (id, to_user_id, template, record_type, record_id, job_id, provider, result, error_code)
      values (${e.id}, ${e.toUserId}, ${e.template}, ${e.recordType}, ${e.recordId},
              ${e.jobId}::bigint, ${e.provider}, ${e.result}, ${e.errorCode})`;
  }
}
