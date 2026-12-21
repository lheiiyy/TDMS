// FS-26 T1: pure rules of the read-only integrity job (PLAN FS-26). No I/O, no clock read. The repository reads
// the rows; these rules judge them and shape the report. Nothing here fixes anything.

/** The most entries of one check in the report; `truncated` says when more exist (as the FS-25 orphan report). */
export const REPORT_LIMIT = 200;

export const INTEGRITY_CHECKS = [
  'orphan_references',
  'history_chains',
  'audit_gaps',
  'backup_hashes',
] as const;
export type IntegrityCheckName = (typeof INTEGRITY_CHECKS)[number];

export interface IntegrityEntry {
  /** What is wrong, for example `brands.region_id -> regions.id` or `HIS-00000012`. */
  ref: string;
  detail: string;
}

export interface CheckResult {
  /** The real number of defects found, even when the list is cut. */
  count: number;
  entries: IntegrityEntry[];
  truncated: boolean;
}

export interface IntegrityReport {
  generated_at: string;
  ok: boolean;
  checks: Record<IntegrityCheckName, CheckResult>;
  /** Owner types of polymorphic references that no table could be matched to (so they were not checked). */
  unchecked_types: string[];
}

/** Cuts a list to REPORT_LIMIT and keeps the real count. */
export function capEntries(
  entries: readonly IntegrityEntry[],
  total = entries.length,
): CheckResult {
  return {
    count: Math.max(total, entries.length),
    entries: entries.slice(0, REPORT_LIMIT),
    truncated: Math.max(total, entries.length) > REPORT_LIMIT,
  };
}

export interface StatusHistoryRow {
  id: string;
  entity: string;
  record_id: string;
  from_status: string | null;
  to_status: string;
}

/**
 * Status history chains: for one (entity, record_id), the rows in order must link: the first row has no
 * `from_status`, and each next row's `from_status` equals the previous row's `to_status`. `rows` must be sorted
 * by entity, record_id and id (the caller's query orders them). Returns one entry per broken link.
 */
export function checkHistoryChains(rows: readonly StatusHistoryRow[]): IntegrityEntry[] {
  const out: IntegrityEntry[] = [];
  let prev: StatusHistoryRow | null = null;
  for (const r of rows) {
    const sameRecord: boolean =
      prev !== null && prev.entity === r.entity && prev.record_id === r.record_id;
    if (!sameRecord) {
      if (r.from_status !== null)
        out.push({
          ref: r.id,
          detail: `${r.entity} ${r.record_id}: the first status row has a from_status (${r.from_status})`,
        });
    } else if (r.from_status !== prev!.to_status) {
      out.push({
        ref: r.id,
        detail: `${r.entity} ${r.record_id}: from_status ${r.from_status ?? 'null'} does not follow ${prev!.to_status}`,
      });
    }
    prev = r;
  }
  return out;
}

/** The numbers missing between the smallest and the largest of `numbers` (a gap in an id sequence). */
export function findSequenceGaps(numbers: readonly number[]): number[] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++)
    for (let n = sorted[i - 1]! + 1; n < sorted[i]!; n++) {
      gaps.push(n);
      if (gaps.length >= 100000) return gaps;
    }
  return gaps;
}

/** The report from the four checks. `ok` is true only when every check found nothing. */
export function buildReport(
  generatedAt: string,
  checks: Record<IntegrityCheckName, CheckResult>,
  uncheckedTypes: readonly string[],
): IntegrityReport {
  return {
    generated_at: generatedAt,
    ok: INTEGRITY_CHECKS.every((c) => checks[c].count === 0),
    checks,
    unchecked_types: [...new Set(uncheckedTypes)].sort(),
  };
}
