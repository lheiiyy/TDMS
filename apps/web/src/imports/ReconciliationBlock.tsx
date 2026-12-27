import type { Reconciliation } from './client';

const COUNTS: [keyof Reconciliation, string][] = [
  ['source_rows', 'Source rows'],
  ['created', 'Created'],
  ['matched', 'Matched'],
  ['unchanged', 'Unchanged'],
  ['review', 'Review'],
  ['rejected', 'Rejected'],
  ['skipped', 'Skipped'],
  ['pending', 'Pending'],
];

/** FS-38: the reconciliation of an HR masterlist batch. Counts and the source checksum only; never a name or number. */
export function ReconciliationBlock({ reconciliation }: { reconciliation: Reconciliation }) {
  return (
    <section aria-labelledby="reconciliation-title" className="flex flex-col gap-2">
      <h2 id="reconciliation-title" className="text-lg font-extrabold">
        Reconciliation
      </h2>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {COUNTS.map(([key, label]) => (
          <div key={key} className="rounded-lg border border-card-line bg-surface p-2 text-sm">
            <dt className="text-ink-secondary">{label}</dt>
            <dd className="text-lg font-extrabold">{reconciliation[key] as number}</dd>
          </div>
        ))}
      </dl>
      <p
        role="status"
        className={`text-sm font-semibold ${reconciliation.reconciled ? 'text-ink-secondary' : 'text-danger'}`}
      >
        {reconciliation.reconciled
          ? 'Reconciled: the counts add up to the source rows.'
          : 'Not reconciled: the counts do not add up to the source rows.'}
      </p>
      <p className="break-all text-sm text-ink-secondary">
        Source SHA-256: {reconciliation.source_sha256 ?? 'No file yet'}
      </p>
    </section>
  );
}
