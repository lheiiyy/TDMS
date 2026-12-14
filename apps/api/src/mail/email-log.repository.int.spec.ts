import 'reflect-metadata';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';
import { EmailLogRepository } from './email-log.repository.js';

// FS-17 PR 1, task 4: the only SQL on email_log (append only), against a real PostgreSQL.
describe('EmailLogRepository (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const repo = new EmailLogRepository();

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
    await insertTestUser(db.prisma);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('appends one row per attempt with no address column, and has no update or delete path', async () => {
    await uow.run(async (tx) => {
      await repo.append(tx, {
        id: 'EML-000001',
        toUserId: 'USR-0001',
        template: 'PASSWORD_RESET',
        recordType: 'password_resets',
        recordId: 'RST-000001',
        jobId: '42',
        provider: 'fake',
        result: 'Failed',
        errorCode: 'MAIL_SEND_FAILED',
      });
      await repo.append(tx, {
        id: 'EML-000002',
        toUserId: 'USR-0001',
        template: 'PASSWORD_RESET',
        recordType: 'password_resets',
        recordId: 'RST-000001',
        jobId: '42',
        provider: 'fake',
        result: 'Sent',
        errorCode: null,
      });
    });
    const rows = await db.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `select id, to_user_id, template, record_type, record_id, job_id::text as job_id, provider,
              result, error_code
       from email_log order by id`,
    );
    expect(rows).toEqual([
      {
        id: 'EML-000001',
        to_user_id: 'USR-0001',
        template: 'PASSWORD_RESET',
        record_type: 'password_resets',
        record_id: 'RST-000001',
        job_id: '42',
        provider: 'fake',
        result: 'Failed',
        error_code: 'MAIL_SEND_FAILED',
      },
      {
        id: 'EML-000002',
        to_user_id: 'USR-0001',
        template: 'PASSWORD_RESET',
        record_type: 'password_resets',
        record_id: 'RST-000001',
        job_id: '42',
        provider: 'fake',
        result: 'Sent',
        error_code: null,
      },
    ]);
    const methods = Object.getOwnPropertyNames(EmailLogRepository.prototype).filter(
      (m) => m !== 'constructor',
    );
    expect(methods).toEqual(['append']);
  });

  it('refuses the root client (the row belongs in a transaction)', async () => {
    await expect(
      repo.append(db.prisma as never, {
        id: 'EML-000003',
        toUserId: 'USR-0001',
        template: 'PASSWORD_RESET',
        recordType: null,
        recordId: null,
        jobId: null,
        provider: 'fake',
        result: 'Sent',
        errorCode: null,
      }),
    ).rejects.toThrow(/transaction client/);
  });
});
