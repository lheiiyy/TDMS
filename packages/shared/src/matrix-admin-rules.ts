// Permission matrix admin and EXECom flag rules (FS-22; D094, D037, AMB-14; PERMISSIONS AR-01, AR-09).
// Pure: no I/O, no clock. The caller passes `now` and the rows it read. The request checks use the same field
// codes and fixed messages as the validation kernel, and a message never echoes the submitted value.
import type { FieldProblem } from './envelope.js';
import {
  MATRIX_ROLES,
  PERM_IDS,
  isPermId,
  matrixCell,
  type MatrixRole,
  type PermId,
} from './permission-matrix.js';
import type { StoredScopeKind } from './permission-rules.js';

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

const MESSAGES = {
  REQUIRED: 'Required.',
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  LENGTH: 'Wrong length.',
  RANGE: 'Out of range.',
  VALUE: 'Not an allowed value.',
} as const;
type Code = keyof typeof MESSAGES;
const problem = (path: string, code: Code): FieldProblem => ({
  path,
  code,
  message: MESSAGES[code],
});
const isPlain = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const shown = (k: string): string => (k.length > 40 ? k.slice(0, 40) : k);

/**
 * Rule ids carried by `BLOCKED_BY_RULE` (plan item 1, L1, L2). The envelope passes only a catalogued `RULE-nnn`
 * id (BUSINESS-RULES), so the plan's working name `RULE-FLAG-LAST-HOLDER` and the PERMISSIONS ids AR-01 and
 * AR-09 cannot be sent as they are: RULE-010 is the EXECom flag rule (D037); RULE-006 is the server-side
 * permission check rule that the matrix guards protect (AR-01 fail closed, AR-09 last Admin, D094).
 */
export const RULE_LAST_HOLDER = 'RULE-010';
/** AR-09 / CFG-008: the last active Admin cannot lose Admin rights (plan L1). */
export const RULE_ADMIN_LOCKOUT = 'RULE-006';
/** AR-01 / D094 (b): a `?` cell, a cell refined by a later slice and a non-Admin PERM-117 or PERM-118 stay deny. */
export const RULE_LOCKED_CELL = 'RULE-006';

/** The reason bounds (plan: 5 to 500 characters). */
export const REASON_MIN = 5;
export const REASON_MAX = 500;
/** At most ten cells per matrix edit (plan item 3). */
export const MAX_EDITS = 10;
export const STORED_SCOPE_KINDS: readonly StoredScopeKind[] = ['all', 'brand', 'stores', 'own'];
export const DECISIONS = ['allow', 'deny'] as const;
export type Decision = (typeof DECISIONS)[number];

/** L1 (A): the Admin cells that must stay allow with scope `all` (edit matrix, set FLAG-001, view audit log). */
export const PROTECTED_ADMIN_PERMS: readonly PermId[] = ['PERM-118', 'PERM-117', 'PERM-113'];
/** D037 and D094 (a): FLAG-001 and the matrix are Admin only, so these stay deny for every other role. */
export const ADMIN_ONLY_PERMS: readonly PermId[] = ['PERM-117', 'PERM-118'];

/**
 * L2 (A): the `?` cells of PERMISSIONS Appendix A for the five matrix roles (D094 (b): deny until a later
 * decision). Kept in step with the document by apps/api/src/authz/permission-matrix.doc.spec.ts.
 */
export const QUESTION_CELLS: readonly (readonly [PermId, MatrixRole])[] = [
  ['PERM-013', 'admin'],
  ['PERM-021', 'officer'],
  ['PERM-025', 'admin'],
  ['PERM-031', 'admin'],
  ['PERM-032', 'admin'],
  ['PERM-033', 'admin'],
  ['PERM-035', 'admin'],
  ['PERM-041', 'admin'],
  ['PERM-042', 'officer'],
  ['PERM-042', 'admin'],
  ['PERM-043', 'admin'],
  ['PERM-044', 'admin'],
  ['PERM-046', 'officer'],
  ['PERM-046', 'supervisor'],
  ['PERM-046', 'manager'],
  ['PERM-046', 'senior'],
  ['PERM-046', 'admin'],
  ['PERM-052', 'admin'],
  ['PERM-053', 'admin'],
  ['PERM-072', 'admin'],
  ['PERM-082', 'senior'],
  ['PERM-082', 'admin'],
  ['PERM-083', 'manager'],
  ['PERM-083', 'senior'],
  ['PERM-084', 'officer'],
  ['PERM-084', 'supervisor'],
  ['PERM-084', 'manager'],
  ['PERM-084', 'senior'],
  ['PERM-084', 'admin'],
  ['PERM-090', 'manager'],
  ['PERM-090', 'senior'],
  ['PERM-090', 'admin'],
  ['PERM-091', 'senior'],
  ['PERM-121', 'officer'],
  ['PERM-112', 'manager'],
  ['PERM-115', 'officer'],
  ['PERM-115', 'supervisor'],
  ['PERM-115', 'manager'],
  ['PERM-115', 'senior'],
  ['PERM-116', 'admin'],
];

// ---------------------------------------------------------------- EXECom flag (FLAG-001, D037)

export interface ExecomFlagRequest {
  execomOfficer: boolean;
  reason: string;
  rowVersion: number;
}

function reasonOf(b: Record<string, unknown>, fields: FieldProblem[]): string {
  if (b.reason === undefined || b.reason === null) fields.push(problem('reason', 'REQUIRED'));
  else if (typeof b.reason !== 'string') fields.push(problem('reason', 'TYPE'));
  else {
    const t = b.reason.trim();
    if (t === '') fields.push(problem('reason', 'REQUIRED'));
    else if (t.length < REASON_MIN || t.length > REASON_MAX)
      fields.push(problem('reason', 'LENGTH'));
    else return t;
  }
  return '';
}

/** Checks `{execom_officer, reason, row_version}` of the flag route. The reason is trimmed. */
export function checkExecomFlagBody(body: unknown): Checked<ExecomFlagRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  for (const k of Object.keys(b))
    if (!['execom_officer', 'reason', 'row_version'].includes(k))
      fields.push(problem(shown(k), 'UNKNOWN_FIELD'));
  let execomOfficer = false;
  if (b.execom_officer === undefined) fields.push(problem('execom_officer', 'REQUIRED'));
  else if (typeof b.execom_officer !== 'boolean') fields.push(problem('execom_officer', 'TYPE'));
  else execomOfficer = b.execom_officer;
  const reason = reasonOf(b, fields);
  let rowVersion = 0;
  if (b.row_version === undefined) fields.push(problem('row_version', 'REQUIRED'));
  else if (typeof b.row_version !== 'number' || !Number.isInteger(b.row_version))
    fields.push(problem('row_version', 'TYPE'));
  else if (b.row_version < 1) fields.push(problem('row_version', 'RANGE'));
  else rowVersion = b.row_version;
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { execomOfficer, reason, rowVersion } };
}

/**
 * L3 (A): clearing FLAG-001 is refused only when the target is the last active holder. An empty start is allowed
 * (Admin sets the first holder), and clearing a user who is not an active holder never empties the set.
 */
export function canClearExecomFlag(activeHolderIds: readonly string[], targetId: string): boolean {
  if (!activeHolderIds.includes(targetId)) return true;
  return activeHolderIds.length > 1;
}

// ---------------------------------------------------------------- matrix edits (D094 (a))

export interface MatrixEdit {
  permissionCode: PermId;
  roleCode: MatrixRole;
  decision: Decision;
  scopeKind: StoredScopeKind;
}

export interface MatrixEditRequest {
  reason: string;
  edits: MatrixEdit[];
}

const EDIT_KEYS = ['permission_code', 'role_code', 'decision', 'scope_kind'];

/**
 * Checks `{reason, edits: [{permission_code, role_code, decision, scope_kind}]}`: one to ten cells, known PERM
 * ids, the five matrix roles only (Store Head and Area Manager have no cells), known decisions and scope kinds,
 * no cell twice, and a reason of 5 to 500 characters.
 */
export function validateMatrixEdits(body: unknown): Checked<MatrixEditRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  for (const k of Object.keys(b))
    if (!['reason', 'edits'].includes(k)) fields.push(problem(shown(k), 'UNKNOWN_FIELD'));
  const reason = reasonOf(b, fields);
  const edits: MatrixEdit[] = [];
  if (b.edits === undefined) fields.push(problem('edits', 'REQUIRED'));
  else if (!Array.isArray(b.edits)) fields.push(problem('edits', 'TYPE'));
  else if (b.edits.length === 0) fields.push(problem('edits', 'REQUIRED'));
  else if (b.edits.length > MAX_EDITS) fields.push(problem('edits', 'LENGTH'));
  else {
    const seen = new Set<string>();
    b.edits.forEach((e: unknown, i: number) => {
      const at = `edits.${i}`;
      if (!isPlain(e)) {
        fields.push(problem(at, 'TYPE'));
        return;
      }
      const before = fields.length;
      for (const k of Object.keys(e))
        if (!EDIT_KEYS.includes(k)) fields.push(problem(`${at}.${shown(k)}`, 'UNKNOWN_FIELD'));
      const pick = <T extends string>(key: string, ok: (v: string) => boolean): T | null => {
        const v = e[key];
        if (v === undefined) fields.push(problem(`${at}.${key}`, 'REQUIRED'));
        else if (typeof v !== 'string') fields.push(problem(`${at}.${key}`, 'TYPE'));
        else if (!ok(v)) fields.push(problem(`${at}.${key}`, 'VALUE'));
        else return v as T;
        return null;
      };
      const permissionCode = pick<PermId>('permission_code', isPermId);
      const roleCode = pick<MatrixRole>('role_code', (v) =>
        (MATRIX_ROLES as readonly string[]).includes(v),
      );
      const decision = pick<Decision>('decision', (v) =>
        (DECISIONS as readonly string[]).includes(v),
      );
      const scopeKind = pick<StoredScopeKind>('scope_kind', (v) =>
        (STORED_SCOPE_KINDS as readonly string[]).includes(v),
      );
      if (fields.length > before || !permissionCode || !roleCode || !decision || !scopeKind) return;
      const key = `${roleCode}|${permissionCode}`;
      if (seen.has(key)) {
        fields.push(problem(at, 'VALUE'));
        return;
      }
      seen.add(key);
      edits.push({ permissionCode, roleCode, decision, scopeKind });
    });
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { reason, edits } };
}

/**
 * L2 (A): the rule id that locks a cell against any edit, or null when the cell is open. Locked: the three
 * protected Admin cells (AR-09); PERM-117 and PERM-118 for every other role; every `?` cell and every cell whose
 * approved source is a qualifier for a later slice (`refine` in the matrix data) (AR-01, D094 (b)).
 */
export function lockedCellRule(perm: PermId, role: MatrixRole): string | null {
  if (role === 'admin' && PROTECTED_ADMIN_PERMS.includes(perm)) return RULE_ADMIN_LOCKOUT;
  if (role !== 'admin' && ADMIN_ONLY_PERMS.includes(perm)) return RULE_LOCKED_CELL;
  if (QUESTION_CELLS.some(([p, r]) => p === perm && r === role)) return RULE_LOCKED_CELL;
  if (matrixCell(perm, role).refine) return RULE_LOCKED_CELL;
  return null;
}

export function isLockedCell(perm: PermId, role: MatrixRole): boolean {
  return lockedCellRule(perm, role) !== null;
}

export interface CellState {
  readonly permissionCode: string;
  readonly roleCode: string;
  readonly decision: Decision;
  readonly scopeKind: StoredScopeKind;
}

/**
 * L1 (A): true when, after an edit, the Admin role would not hold every protected PERM id with an explicit allow
 * and scope `all`, or no active Admin user would exist. `adminCells` are the cells in force; only Admin cells of
 * the protected PERM ids count, so a cell of another role is ignored.
 */
export function wouldLockOutAdmin(input: {
  adminCells: readonly CellState[];
  activeAdmins: number;
}): boolean {
  if (!(input.activeAdmins >= 1)) return true;
  return PROTECTED_ADMIN_PERMS.some((perm) => {
    const c = input.adminCells.find((x) => x.roleCode === 'admin' && x.permissionCode === perm);
    return !c || c.decision !== 'allow' || c.scopeKind !== 'all';
  });
}

// ---------------------------------------------------------------- matrix read (AR-08)

export interface StoredRow {
  readonly id: string;
  readonly roleCode: string;
  readonly permissionCode: string;
  readonly decision: Decision;
  readonly scopeKind: StoredScopeKind;
  readonly effectiveFrom: Date;
}

export interface CellInForce {
  id: string | null;
  permissionCode: PermId;
  roleCode: MatrixRole;
  decision: Decision;
  scopeKind: StoredScopeKind;
  effectiveFrom: Date | null;
}

/**
 * The cell in force at `now` for every PERM id and each of the five matrix roles: the latest row whose
 * `effectiveFrom` is not after `now` (the same choice as `permissionRules.decide`). A cell with no row is deny
 * (fail closed) with no id and no date. Rows of other roles (Store Head, Area Manager) are not listed.
 */
export function cellsInForce(rows: readonly StoredRow[], now: Date): CellInForce[] {
  const best = new Map<string, StoredRow>();
  for (const r of rows) {
    if (r.effectiveFrom.getTime() > now.getTime()) continue;
    const key = `${r.roleCode}|${r.permissionCode}`;
    const cur = best.get(key);
    if (!cur || r.effectiveFrom.getTime() > cur.effectiveFrom.getTime()) best.set(key, r);
  }
  const out: CellInForce[] = [];
  for (const permissionCode of PERM_IDS)
    for (const roleCode of MATRIX_ROLES) {
      const r = best.get(`${roleCode}|${permissionCode}`);
      out.push(
        r
          ? {
              id: r.id,
              permissionCode,
              roleCode,
              decision: r.decision,
              scopeKind: r.scopeKind,
              effectiveFrom: r.effectiveFrom,
            }
          : {
              id: null,
              permissionCode,
              roleCode,
              decision: 'deny',
              scopeKind: 'all',
              effectiveFrom: null,
            },
      );
    }
  return out;
}
