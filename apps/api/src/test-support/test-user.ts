import type { PrismaService } from '../database/prisma.service.js';

/**
 * FS-14 PR 1: audit_log.user_id now references users(id), so a test that writes an audit row for a
 * user inserts a matching synthetic users row first. The hash is a placeholder, not a real password.
 * Test database only; no real name, ID or password.
 */
export async function insertTestUser(
  prisma: PrismaService,
  id = 'USR-0001',
  hrEmployeeNo = '900001',
): Promise<void> {
  await prisma.$executeRaw`
    insert into users (id, hr_employee_no, short_name, role_code, password_hash)
    values (${id}, ${hrEmployeeNo}, ${'Test ' + id}, 'admin', 'not-a-real-hash')
    on conflict (id) do nothing`;
}
