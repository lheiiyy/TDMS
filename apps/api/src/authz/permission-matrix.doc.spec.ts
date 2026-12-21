import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matrixAdminRules, permissionMatrix as matrix } from '@tdms/shared';

const DOC = fileURLToPath(new URL('../../../../docs/PERMISSIONS.md', import.meta.url));

/** Parses Appendix A of PERMISSIONS.md: one entry per PERM row with its five TDD role cells. */
function parseAppendixA(): Map<string, string[]> {
  const text = readFileSync(DOC, 'utf8');
  const appendix = text.split('## Appendix A')[1];
  if (!appendix) throw new Error('Appendix A not found in PERMISSIONS.md');
  const rows = new Map<string, string[]>();
  for (const line of appendix.split('\n')) {
    if (!/^\| PERM-\d{3} \|/.test(line)) continue;
    const cells = line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
    rows.set(cells[0]!, cells.slice(2, 7));
  }
  return rows;
}

// FS-18 request item 1: the seed data must say what the document says (the document is the authority).
describe('permission matrix data agrees with PERMISSIONS.md Appendix A', () => {
  const rows = parseAppendixA();

  it('lists exactly the PERM ids of the document, in the same order', () => {
    expect([...rows.keys()]).toEqual([...matrix.PERM_IDS]);
  });

  it.each([...matrix.PERM_IDS])('%s: every role cell equals the mapped document cell', (perm) => {
    const doc = rows.get(perm)!;
    matrix.MATRIX_ROLES.forEach((role, i) => {
      const want = matrix.mapCell(perm, doc[i]!);
      const got = matrix.matrixCell(perm, role);
      expect({ role, decision: got.decision, scope: got.scopeKind }).toEqual({
        role,
        decision: want.decision,
        scope: want.scopeKind,
      });
    });
  });

  it('every question-mark cell of the document is deny in the data (D094 b)', () => {
    for (const [perm, cells] of rows)
      matrix.MATRIX_ROLES.forEach((role, i) => {
        if (cells[i] === '?')
          expect(matrix.matrixCell(perm as matrix.PermId, role).decision).toBe('deny');
      });
  });

  // FS-22 plan L2 (A): the locked `?` cells of the matrix editor are exactly the document's `?` cells.
  it('the locked question-mark cells of the matrix editor equal the document (FS-22 L2)', () => {
    const fromDoc: string[] = [];
    for (const [perm, cells] of rows)
      matrix.MATRIX_ROLES.forEach((role, i) => {
        if (cells[i] === '?') fromDoc.push(`${perm} ${role}`);
      });
    expect(matrixAdminRules.QUESTION_CELLS.map(([p, r]) => `${p} ${r}`).sort()).toEqual(
      fromDoc.sort(),
    );
  });
});
