// WF-011 Store (location) deactivation: the skeleton (FS-29 T8; docs/WORKFLOWS.md WF-011; plan S7).
// Pure: no I/O, no clock ("today" is an argument). One transition, Active to Deactivated, with a required
// reason and an effective date. Reactivation is the plain master data action back to Active (FS-28). Not
// built (plan S7): the supervisor queue, notifications, an approval path and the effects on plans, tasks
// and cases; they need entities that do not exist yet and are follow-ups.
import type { Checked } from './master-data.js';
import { run, type ObjectSchema } from './validate.js';

/** The WF-011 states and the stored location status each one is (ENT-012; plan S4). */
export const WF011_STATES = ['Active', 'Deactivated'] as const;
export type Wf011State = (typeof WF011_STATES)[number];
export type LocationStatus = 'active' | 'inactive';

/** The `entity` of the status_history row of a location (DATA-MODEL section 3). */
export const WF011_ENTITY = 'locations';
export const WF011_REASON_MAX = 500;

export function wf011State(status: LocationStatus): Wf011State {
  if (status === 'active') return 'Active';
  if (status === 'inactive') return 'Deactivated';
  throw new Error('Unknown location status.');
}

/**
 * The one WF-011 transition. A location that is Active may be deactivated; one that is already
 * Deactivated is no change (`changed: false`, as for every master data record), so nothing is written.
 */
export function deactivateTransition(status: LocationStatus): {
  from: Wf011State;
  to: Wf011State;
  next: LocationStatus;
  changed: boolean;
} {
  const from = wf011State(status);
  return { from, to: 'Deactivated', next: 'inactive', changed: from !== 'Deactivated' };
}

export interface DeactivationInput {
  rowVersion: number;
  reason: string;
  effectiveDate: string;
}

const DEACTIVATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    row_version: { type: 'int', required: true, min: 1 },
    reason: { type: 'text', required: true, min: 1, max: WF011_REASON_MAX },
    effective_date: { type: 'date' },
  },
};

/**
 * Body of `locations.deactivate`: `row_version`, `reason` (required, trimmed, not blank) and
 * `effective_date` (yyyy-mm-dd, default `today`, passed in by the caller).
 */
export function checkDeactivation(body: unknown, today: string): Checked<DeactivationInput> {
  let input = body;
  if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
    const b = body as Record<string, unknown>;
    input = typeof b.reason === 'string' ? { ...b, reason: b.reason.trim() } : b;
  }
  const r = run(input, DEACTIVATE_SCHEMA);
  if (!r.ok) return r;
  return {
    ok: true,
    value: {
      rowVersion: r.value.row_version as number,
      reason: r.value.reason as string,
      effectiveDate: (r.value.effective_date as string | undefined) ?? today,
    },
  };
}

/** The status record (one status_history row) of a WF-011 change. The id is allocated by the caller. */
export interface StatusRecord {
  entity: typeof WF011_ENTITY;
  recordId: string;
  fromStatus: LocationStatus;
  toStatus: LocationStatus;
  effectiveDate: string;
  remark: string | null;
}

export function statusRecord(
  recordId: string,
  fromStatus: LocationStatus,
  toStatus: LocationStatus,
  effectiveDate: string,
  remark: string | null,
): StatusRecord {
  return { entity: WF011_ENTITY, recordId, fromStatus, toStatus, effectiveDate, remark };
}

/** The deactivation record for a location (WF-011 row 1): the reason is the remark. */
export function deactivationRecord(recordId: string, input: DeactivationInput): StatusRecord {
  return statusRecord(recordId, 'active', 'inactive', input.effectiveDate, input.reason);
}
