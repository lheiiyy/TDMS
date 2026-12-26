import { errors } from '@tdms/shared';
import { AuditWriter, SENSITIVE_ACTIONS, type Transaction } from './audit.writer.js';

/** A stand-in for the transaction client: records the SQL calls, no database. */
function fakeTx(): { tx: Transaction; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const tx = {
    $executeRaw: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(1);
    },
  } as unknown as Transaction;
  return { tx, calls };
}

describe('AuditWriter (unit)', () => {
  const writer = new AuditWriter();

  it('lists the sensitive actions that need a reason', () => {
    expect([...SENSITIVE_ACTIONS].sort()).toEqual([
      'ADMIN.DELETED',
      'ADMIN.EDITED',
      'ADMIN.RESTORED',
      'DELEGATION.APPROVED',
      'EMPLOYEE.DEACTIVATED',
      'EMPLOYEE.REACTIVATED',
      'IMPORT.REJECTED',
      'MONTH.REOPENED',
      'PERSON.DEACTIVATED',
      'PERSON.MERGED',
      'PERSON.REACTIVATED',
      'USER.DEACTIVATED',
      'USER.REACTIVATED',
      'USER.ROLE_CHANGED',
    ]);
  });

  it.each([undefined, null, '', '   '])(
    'rejects a sensitive action with reason %p as VALIDATION, and writes nothing',
    async (reason) => {
      const { tx, calls } = fakeTx();
      const write = writer.write(tx, { id: 'AUD-000001', action: 'MONTH.REOPENED', reason });
      await expect(write).rejects.toBeInstanceOf(errors.AppError);
      await expect(write).rejects.toMatchObject({
        code: 'VALIDATION',
        details: { fields: [{ path: 'reason', code: 'REQUIRED' }] },
      });
      expect(calls).toHaveLength(0);
    },
  );

  it('FS-23: ADMIN.EDITED without a reason is refused at the writer too', async () => {
    const { tx, calls } = fakeTx();
    await expect(
      writer.write(tx, { id: 'AUD-000001', action: 'ADMIN.EDITED', reason: '  ' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(calls).toHaveLength(0);
  });

  it.each(['ADMIN.DELETED', 'ADMIN.RESTORED'])(
    'FS-24: %s without a reason is refused at the writer too',
    async (action) => {
      const { tx, calls } = fakeTx();
      await expect(
        writer.write(tx, { id: 'AUD-000001', action, reason: ' ' }),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(calls).toHaveLength(0);
    },
  );

  it('writes a sensitive action that carries a reason, and an ordinary action without one', async () => {
    const { tx, calls } = fakeTx();
    await writer.write(tx, {
      id: 'AUD-000001',
      action: 'DELEGATION.APPROVED',
      reason: 'Covering leave.',
    });
    await writer.write(tx, { id: 'AUD-000002', action: 'VISIT.PLANNED' });
    expect(calls).toHaveLength(2);
  });

  it('refuses the root client: the audit row must be written inside a transaction', async () => {
    const { tx } = fakeTx();
    const root = Object.assign(tx, { $connect: () => undefined });
    await expect(writer.write(root, { id: 'AUD-000001', action: 'VISIT.PLANNED' })).rejects.toThrow(
      /transaction client/,
    );
  });
});
