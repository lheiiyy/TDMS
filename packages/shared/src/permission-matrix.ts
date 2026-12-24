// Role-permission matrix as data (FS-18, D094): PERMISSIONS Appendix A for the five TDD roles O, S, M, Sr, A.
// Generated once from the document and kept in step by apps/api/src/authz/permission-matrix.doc.spec.ts.
// Store Head and Area Manager have no accounts in v1 and no cells here (they are denied). Pure data: no I/O.

export const MATRIX_ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
export type MatrixRole = (typeof MATRIX_ROLES)[number];
export type PermDecision = 'allow' | 'deny';
export type PermScopeKind = 'all' | 'own';

export interface MatrixCell {
  readonly decision: PermDecision;
  readonly scopeKind: PermScopeKind;
  /** A deny whose document cell holds a qualifier: the cell text and the slice that will refine it. */
  readonly refine?: { readonly cell: string; readonly slice: string };
}

export const PERM_IDS = [
  'PERM-010',
  'PERM-011',
  'PERM-012',
  'PERM-013',
  'PERM-014',
  'PERM-015',
  'PERM-020',
  'PERM-021',
  'PERM-022',
  'PERM-023',
  'PERM-024',
  'PERM-025',
  'PERM-030',
  'PERM-031',
  'PERM-032',
  'PERM-033',
  'PERM-034',
  'PERM-035',
  'PERM-040',
  'PERM-041',
  'PERM-042',
  'PERM-043',
  'PERM-044',
  'PERM-045',
  'PERM-046',
  'PERM-050',
  'PERM-051',
  'PERM-052',
  'PERM-053',
  'PERM-060',
  'PERM-061',
  'PERM-070',
  'PERM-071',
  'PERM-072',
  'PERM-073',
  'PERM-080',
  'PERM-081',
  'PERM-082',
  'PERM-083',
  'PERM-084',
  'PERM-090',
  'PERM-091',
  'PERM-120',
  'PERM-121',
  'PERM-100',
  'PERM-101',
  'PERM-102',
  'PERM-103',
  'PERM-110',
  'PERM-111',
  'PERM-112',
  'PERM-113',
  'PERM-114',
  'PERM-115',
  'PERM-116',
  'PERM-117',
  'PERM-118',
  'PERM-130',
] as const;
export type PermId = (typeof PERM_IDS)[number];

const A = { decision: 'allow', scopeKind: 'all' } as const;
const O = { decision: 'allow', scopeKind: 'own' } as const;
const D = { decision: 'deny', scopeKind: 'all' } as const;
const q = (cell: string, slice: string): MatrixCell => ({
  decision: 'deny',
  scopeKind: 'all',
  refine: { cell, slice },
});

type Row = readonly [MatrixCell, MatrixCell, MatrixCell, MatrixCell, MatrixCell];

/** One row per PERM id; cells in MATRIX_ROLES order (officer, supervisor, manager, senior, admin). */
export const PERMISSION_MATRIX: Readonly<Record<PermId, Row>> = {
  // Log visit
  'PERM-010': [A, A, A, A, D],
  // Edit visit
  'PERM-011': [O, A, A, A, A],
  // Plan a visit (any store screen)
  'PERM-012': [O, A, A, A, D],
  // Move a plan to another date
  'PERM-013': [q('Asg/Own', 'the owning module slice'), A, A, A, D],
  // Reassign a plan's officer
  'PERM-014': [D, A, A, A, D],
  // View visits, calendar, boards
  'PERM-015': [A, A, A, A, A],
  // Open case
  'PERM-020': [A, A, A, A, D],
  // Schedule verification
  'PERM-021': [D, A, A, A, A],
  // Mark Verified (creates verification visit)
  'PERM-022': [q('Asg', 'the owning module slice'), A, A, A, A],
  // Send report to QA / record endorsement
  'PERM-023': [q('Asg', 'the owning module slice'), A, A, A, A],
  // Close case (approves the CAPAR_CLOSURE request)
  'PERM-024': [D, A, A, A, A],
  // Edit finding blocks / photos
  'PERM-025': [q('Asg', 'the owning module slice'), A, A, A, D],
  // Enroll TL, record entry grades
  'PERM-030': [O, A, A, A, q('Y (edit)', 'the owning module slice')],
  // Certify, extend, close
  'PERM-031': [A, A, A, A, D],
  // Record quit
  'PERM-032': [A, A, A, A, D],
  // Return TL to Probationary
  'PERM-033': [D, A, A, A, D],
  // Promote
  'PERM-034': [D, A, A, A, A],
  // Uniform transactions
  'PERM-035': [A, A, A, A, D],
  // View trainee monitoring, EXECom
  'PERM-040': [A, A, A, A, A],
  // Enroll trainee / edit grades
  'PERM-041': [O, A, A, A, D],
  // Create batch
  'PERM-042': [D, A, A, A, D],
  // Adjust one trainee's milestone dates
  'PERM-043': [A, A, A, A, D],
  // Submit import for verification
  // FS-31 plan L2 (A, Leo): Admin runs imports, so the Admin cell is Y (was `?`).
  'PERM-044': [A, A, A, A, A],
  // Verify / commit / reject import
  'PERM-045': [
    q('FLAG-001 only', 'FS-22'),
    q('FLAG-001 only', 'FS-22'),
    q('FLAG-001 only', 'FS-22'),
    q('FLAG-001 only', 'FS-22'),
    q('FLAG-001 only', 'FS-22'),
  ],
  // Pass a trainee below the mark / correct a final status
  'PERM-046': [D, D, D, D, D],
  // Record proficiency / cross-training
  'PERM-050': [A, A, A, A, q('Y (edit)', 'the owning module slice')],
  // View proficiency matrix
  'PERM-051': [A, A, A, A, A],
  // Assign expiry task
  'PERM-052': [D, A, A, A, D],
  // Schedule an assigned expiry task
  'PERM-053': [q('Asg', 'the owning module slice'), A, A, A, D],
  // Create/edit training sessions
  'PERM-060': [O, A, A, A, A],
  // Programs and master data
  'PERM-061': [q('V', 'the owning module slice'), q('V', 'the owning module slice'), A, A, A],
  // Upload library files
  'PERM-070': [A, A, A, A, A],
  // View restricted files
  'PERM-071': [D, A, A, A, A],
  // Answer LMS question, publish FAQ
  'PERM-072': [D, A, A, A, D],
  // View library / LMS
  'PERM-073': [A, A, A, A, A],
  // My scorecard (read only)
  'PERM-080': [O, D, D, D, D],
  // View/edit all scorecards
  'PERM-081': [D, A, A, A, q('V', 'the owning module slice')],
  // Set monthly targets
  'PERM-082': [D, A, A, D, D],
  // Mark team attendance log
  'PERM-083': [D, A, D, D, D],
  // Import coaching survey
  'PERM-084': [D, D, D, D, D],
  // Close month
  'PERM-090': [D, A, D, D, D],
  // Reopen month (reason logged)
  'PERM-091': [D, D, A, D, A],
  // View reports / export
  'PERM-120': [A, A, A, A, A],
  // Generate Daily Activities / Store Visit Report
  'PERM-121': [D, A, A, A, D],
  // Approvals queue (approver inbox of `approval_requests`; a user sees only the requests that role may decide)
  'PERM-100': [D, A, A, A, A],
  // Request delegation
  'PERM-101': [D, A, A, A, D],
  // Approve delegation
  'PERM-102': [
    D,
    D,
    q('Y (S requests)', 'FS-19/FS-20'),
    q('Y (S, M)', 'FS-19/FS-20'),
    q('Y (Sr)', 'FS-19/FS-20'),
  ],
  // End delegation early
  'PERM-103': [
    D,
    q('requester', 'FS-19/FS-20'),
    q('requester, M', 'FS-19/FS-20'),
    q('requester', 'FS-19/FS-20'),
    A,
  ],
  // Create/edit users, roles, brands
  'PERM-110': [D, D, D, D, A],
  // Temporary password, clear cooldown
  'PERM-111': [D, D, D, D, A],
  // Settings, lookups, rules
  'PERM-112': [D, D, D, D, A],
  // View audit log
  'PERM-113': [D, D, D, A, A],
  // Admin edit with reason / delete to Recycle bin / restore
  'PERM-114': [D, D, D, D, A],
  // Request deactivation of employee/store/TDD user
  'PERM-115': [D, D, D, D, A],
  // Reassign/close items from a deactivation
  'PERM-116': [D, A, A, A, D],
  // Set FLAG-001 (EXECom officer)
  'PERM-117': [D, D, D, D, A],
  // Edit the permission matrix
  'PERM-118': [D, D, D, D, A],
  // Open/download a stored file
  'PERM-130': [
    q('by category/role rule, checked per request', 'FS-25'),
    q('', 'FS-25'),
    q('', 'FS-25'),
    q('', 'FS-25'),
    q('', 'FS-25'),
  ],
};

/**
 * L2 mapping from a document cell to a matrix cell (FS-18 plan, fail closed). `Y`, `Y (logged)`, `Y†`,
 * `Y (reason)` and `V/E` allow with scope all; `V` allows only for the view-only PERM-071 and PERM-113;
 * `Own` allows with scope own; every other token (`—`, `?`, `Asg`, `Asg/Own`, `Y (edit)`, `FLAG-001 only`,
 * `requester`, `Y (S requests)`, a text rule) denies.
 */
export function mapCell(
  perm: string,
  token: string,
): { decision: PermDecision; scopeKind: PermScopeKind } {
  const t = token.replace(/\s*\(AMB-03\)$/, '').trim();
  if (['Y', 'Y (logged)', 'Y†', 'Y (reason)', 'V/E'].includes(t))
    return { decision: 'allow', scopeKind: 'all' };
  if ((t === 'V' || t.startsWith('V (incl.')) && (perm === 'PERM-071' || perm === 'PERM-113'))
    return { decision: 'allow', scopeKind: 'all' };
  if (t === 'Own') return { decision: 'allow', scopeKind: 'own' };
  return { decision: 'deny', scopeKind: 'all' };
}

export function matrixCell(perm: PermId, role: MatrixRole): MatrixCell {
  return PERMISSION_MATRIX[perm][MATRIX_ROLES.indexOf(role)]!;
}

export function isPermId(value: string): value is PermId {
  return (PERM_IDS as readonly string[]).includes(value);
}
