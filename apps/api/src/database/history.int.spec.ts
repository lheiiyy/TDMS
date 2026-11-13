import 'reflect-metadata';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { HistoryWriter } from './history.writer.js';

// FS-08 PR 2 against the real migrations (db/migrations): status_history and record_history are
// append-only and are written in the same transaction as the business change.
describe('status_history and record_history (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const writer = new HistoryWriter();

  const count = async (table: string): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`)
    )[0]!.n;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    // A stand-in business table for the transaction tests (test database only; no real schema).
    await db.prisma.$executeRawUnsafe(
      'create table probe_business (id text primary key, status text not null)',
    );
    await db.prisma.$transaction(async (tx) => {
      await writer.writeStatus(tx, {
        id: 'HIS-00000001',
        entity: 'employees',
        recordId: 'EMP-000001',
        fromStatus: null,
        toStatus: 'Active',
        effectiveDate: '2026-11-13',
        remark: 'Hired.',
        userId: 'USR-0001',
      });
      await writer.writeFields(tx, [
        {
          id: 'HIS-00000002',
          entity: 'persons',
          recordId: 'PER-000001',
          field: 'mobile',
          oldValue: '0917',
          newValue: '0918',
          userId: 'USR-0001',
        },
      ]);
    });
  });

  afterAll(async () => {
    await db.drop();
  });

  it('stores the status row as written', async () => {
    const rows = await db.prisma.$queryRaw<Record<string, unknown>[]>`
      select id, entity, record_id, from_status, to_status, to_char(effective_date, 'YYYY-MM-DD') as effective_date, remark, user_id
      from status_history where id = 'HIS-00000001'`;
    expect(rows[0]).toEqual({
      id: 'HIS-00000001',
      entity: 'employees',
      record_id: 'EMP-000001',
      from_status: null,
      to_status: 'Active',
      effective_date: '2026-11-13',
      remark: 'Hired.',
      user_id: 'USR-0001',
    });
  });

  it('stores the field row as written', async () => {
    const rows = await db.prisma.$queryRaw<Record<string, unknown>[]>`
      select id, entity, record_id, field, old_value, new_value, user_id
      from record_history where id = 'HIS-00000002'`;
    expect(rows[0]).toEqual({
      id: 'HIS-00000002',
      entity: 'persons',
      record_id: 'PER-000001',
      field: 'mobile',
      old_value: '0917',
      new_value: '0918',
      user_id: 'USR-0001',
    });
  });

  it.each(['status_history', 'record_history'])('%s rejects UPDATE', async (table) => {
    await expect(db.prisma.$executeRawUnsafe(`update ${table} set entity = 'x'`)).rejects.toThrow(
      /append-only/,
    );
  });

  it.each(['status_history', 'record_history'])('%s rejects DELETE', async (table) => {
    await expect(db.prisma.$executeRawUnsafe(`delete from ${table}`)).rejects.toThrow(
      /append-only/,
    );
  });

  it.each(['status_history', 'record_history'])('%s rejects TRUNCATE', async (table) => {
    await expect(db.prisma.$executeRawUnsafe(`truncate ${table}`)).rejects.toThrow(/append-only/);
    expect(await count(table)).toBe(1);
  });

  it('rejects an id outside the FS-07 format HIS-00000000', async () => {
    await expect(
      db.prisma
        .$executeRaw`insert into status_history (id, entity, record_id, to_status, effective_date) values ('HIS-1', 'e', 'r', 's', '2026-01-01')`,
    ).rejects.toThrow(/status_history_id_format/);
    await expect(
      db.prisma
        .$executeRaw`insert into record_history (id, entity, record_id, field) values ('HIS-1', 'e', 'r', 'f')`,
    ).rejects.toThrow(/record_history_id_format/);
  });

  it('commits the status change and its history row together', async () => {
    await db.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`insert into probe_business (id, status) values ('EMP-000002', 'Active')`;
      await writer.writeStatus(tx, {
        id: 'HIS-00000003',
        entity: 'probe_business',
        recordId: 'EMP-000002',
        toStatus: 'Active',
        effectiveDate: '2026-11-13',
      });
    });
    expect(await count('probe_business')).toBe(1);
    const rows = await db.prisma.$queryRaw<{ n: number }[]>`
      select count(*)::int as n from status_history where record_id = 'EMP-000002'`;
    expect(rows[0]!.n).toBe(1);
  });

  it('a forced failure after the writes rolls back the status change and both history rows', async () => {
    const before = {
      business: await count('probe_business'),
      status: await count('status_history'),
      record: await count('record_history'),
    };
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into probe_business (id, status) values ('EMP-000003', 'Active')`;
        await writer.writeStatus(tx, {
          id: 'HIS-00000004',
          entity: 'probe_business',
          recordId: 'EMP-000003',
          toStatus: 'Active',
          effectiveDate: '2026-11-13',
        });
        await writer.writeFields(tx, [
          { id: 'HIS-00000005', entity: 'probe_business', recordId: 'EMP-000003', field: 'status' },
        ]);
        throw new Error('forced failure');
      }),
    ).rejects.toThrow('forced failure');
    expect(await count('probe_business')).toBe(before.business);
    expect(await count('status_history')).toBe(before.status);
    expect(await count('record_history')).toBe(before.record);
  });

  it('a failing history write rolls back the business row too', async () => {
    const before = await count('probe_business');
    await expect(
      db.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into probe_business (id, status) values ('EMP-000004', 'Active')`;
        await writer.writeStatus(tx, {
          id: 'not-a-history-id',
          entity: 'probe_business',
          recordId: 'EMP-000004',
          toStatus: 'Active',
          effectiveDate: '2026-11-13',
        });
      }),
    ).rejects.toThrow();
    expect(await count('probe_business')).toBe(before);
  });

  it('refuses the root client, so a history row cannot commit on its own', async () => {
    await expect(
      writer.writeStatus(db.prisma, {
        id: 'HIS-00000006',
        entity: 'e',
        recordId: 'r',
        toStatus: 's',
        effectiveDate: '2026-11-13',
      }),
    ).rejects.toThrow(/transaction client/);
  });

  it('caps old and new values at 50,000 characters (DATA-MODEL P10)', async () => {
    await expect(
      db.prisma.$transaction(async (tx) => {
        await writer.writeFields(tx, [
          {
            id: 'HIS-00000007',
            entity: 'persons',
            recordId: 'PER-000001',
            field: 'note',
            newValue: 'x'.repeat(50001),
          },
        ]);
      }),
    ).rejects.toThrow(/record_history_new_value_size/);
  });
});
