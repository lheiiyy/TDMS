import { HistoryWriter, type FieldChange } from './history.writer.js';
import type { Transaction } from './transaction.js';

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

describe('HistoryWriter (unit)', () => {
  const writer = new HistoryWriter();

  it('writes one status row', async () => {
    const { tx, calls } = fakeTx();
    await writer.writeStatus(tx, {
      id: 'HIS-00000001',
      entity: 'employees',
      recordId: 'EMP-000001',
      toStatus: 'Active',
      effectiveDate: '2026-11-13',
    });
    expect(calls).toHaveLength(1);
  });

  it('writes one record_history row per changed field', async () => {
    const { tx, calls } = fakeTx();
    const changes: FieldChange[] = [
      { id: 'HIS-00000002', entity: 'persons', recordId: 'PER-000001', field: 'mobile' },
      { id: 'HIS-00000003', entity: 'persons', recordId: 'PER-000001', field: 'last_name' },
    ];
    await writer.writeFields(tx, changes);
    expect(calls).toHaveLength(2);
  });

  it('refuses the root client: history must be written inside a transaction', async () => {
    const { tx } = fakeTx();
    const root = Object.assign(tx, { $connect: () => undefined });
    await expect(
      writer.writeStatus(root, {
        id: 'HIS-00000001',
        entity: 'employees',
        recordId: 'EMP-000001',
        toStatus: 'Active',
        effectiveDate: '2026-11-13',
      }),
    ).rejects.toThrow(/transaction client/);
    await expect(writer.writeFields(root, [])).rejects.toThrow(/transaction client/);
  });
});
