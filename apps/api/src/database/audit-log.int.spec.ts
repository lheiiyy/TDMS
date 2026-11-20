import 'reflect-metadata';
import { errors } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { insertTestUser } from '../test-support/test-user.js';
import { AuditWriter } from './audit.writer.js';

// FS-08 PR 1 against the real migrations (db/migrations): audit_log is append-only and is written
// in the same transaction as the business change.
describe('audit_log (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const writer = new AuditWriter();

  const count = async (table: 'audit_log' | 'probe_business'): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`)
    )[0]!.n;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    await insertTestUser(db.prisma);
    // A stand-in business table for the transaction tests (test database only; no real schema).
    await db.prisma.$executeRawUnsafe(
      'create table probe_business (id text primary key, name text not null)',
    );
    await db.prisma.$transaction(async (tx) => {
      await writer.write(tx, {
        id: 'AUD-000001',
        action: 'VISIT.PLANNED',
        entity: 'visit_plans',
        recordId: 'VIS-2026-000001',
        newValue: { status: 'Planned' },
        userId: 'USR-0001',
        hrEmployeeNo: 'EMP-000001',
      });
    });
  });

  afterAll(async () => {
    await db.drop();
  });

  it('stores the row as written', async () => {
    const rows = await db.prisma.$queryRaw<Record<string, unknown>[]>`
      select id, action, entity, record_id, old_value, new_value, user_id, hr_employee_no, reason
      from audit_log where id = 'AUD-000001'`;
    expect(rows[0]).toEqual({
      id: 'AUD-000001',
      action: 'VISIT.PLANNED',
      entity: 'visit_plans',
      record_id: 'VIS-2026-000001',
      old_value: null,
      new_value: { status: 'Planned' },
      user_id: 'USR-0001',
      hr_employee_no: 'EMP-000001',
      reason: null,
    });
  });

  it('rejects UPDATE', async () => {
    await expect(
      db.prisma.$executeRaw`update audit_log set action = 'X.Y' where id = 'AUD-000001'`,
    ).rejects.toThrow(/append-only/);
  });

  it('rejects DELETE', async () => {
    await expect(db.prisma.$executeRaw`delete from audit_log`).rejects.toThrow(/append-only/);
  });

  it('rejects TRUNCATE', async () => {
    await expect(db.prisma.$executeRawUnsafe('truncate audit_log')).rejects.toThrow(/append-only/);
    expect(await count('audit_log')).toBeGreaterThanOrEqual(1);
  });

  it('rejects an id outside the FS-07 format AUD-000000', async () => {
    await expect(
      db.prisma.$executeRaw`insert into audit_log (id, action) values ('AUD-1', 'X.Y')`,
    ).rejects.toThrow(/audit_log_id_format/);
  });

  it('commits the business row and its audit row together', async () => {
    await db.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`insert into probe_business (id, name) values ('BRD-0001', 'Figaro')`;
      await writer.write(tx, {
        id: 'AUD-000002',
        action: 'BRAND.CREATED',
        entity: 'probe_business',
        recordId: 'BRD-0001',
        newValue: { name: 'Figaro' },
      });
    });
    const rows = await db.prisma.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from audit_log where record_id = 'BRD-0001'`;
    expect(rows[0]!.n).toBe(1);
    expect(await count('probe_business')).toBe(1);
  });

  it('a forced failure after both writes rolls back the business row and the audit row', async () => {
    const before = { audit: await count('audit_log'), business: await count('probe_business') };
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into probe_business (id, name) values ('BRD-0002', 'Rolled')`;
        await writer.write(tx, {
          id: 'AUD-000003',
          action: 'BRAND.CREATED',
          entity: 'probe_business',
          recordId: 'BRD-0002',
        });
        throw new Error('forced failure');
      }),
    ).rejects.toThrow('forced failure');
    expect(await count('audit_log')).toBe(before.audit);
    expect(await count('probe_business')).toBe(before.business);
  });

  it('a failing audit write rolls back the business row too', async () => {
    const before = await count('probe_business');
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into probe_business (id, name) values ('BRD-0003', 'Rolled')`;
        await writer.write(tx, { id: 'not-an-audit-id', action: 'BRAND.CREATED' });
      }),
    ).rejects.toThrow();
    expect(await count('probe_business')).toBe(before);
  });

  it('a sensitive action without a reason is refused and rolls the change back', async () => {
    const before = { audit: await count('audit_log'), business: await count('probe_business') };
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into probe_business (id, name) values ('BRD-0004', 'Rolled')`;
        await writer.write(tx, { id: 'AUD-000004', action: 'MONTH.REOPENED', reason: ' ' });
      }),
    ).rejects.toBeInstanceOf(errors.AppError);
    expect(await count('audit_log')).toBe(before.audit);
    expect(await count('probe_business')).toBe(before.business);

    await db.prisma.$transaction(async (tx) => {
      await writer.write(tx, {
        id: 'AUD-000005',
        action: 'MONTH.REOPENED',
        reason: 'Late attendance import.',
      });
    });
    const rows = await db.prisma.$queryRaw<{ reason: string }[]>`
      select reason from audit_log where id = 'AUD-000005'`;
    expect(rows[0]!.reason).toBe('Late attendance import.');
  });

  it('refuses the root client, so an audit row cannot commit on its own', async () => {
    await expect(
      writer.write(db.prisma, { id: 'AUD-000006', action: 'VISIT.PLANNED' }),
    ).rejects.toThrow(/transaction client/);
  });

  it('caps old and new values at 50,000 characters (DATA-MODEL P10)', async () => {
    await expect(
      db.prisma.$transaction(async (tx) => {
        await writer.write(tx, {
          id: 'AUD-000007',
          action: 'VISIT.EDITED',
          newValue: { note: 'x'.repeat(50001) },
        });
      }),
    ).rejects.toThrow(/audit_log_new_value_size/);
  });
});
