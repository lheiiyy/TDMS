import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { permissionMatrix as matrix } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FixedClock } from '../settings/clock.port.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { permissionMatrixSeed } from './permission-matrix.seed.js';
import { DelegatedRolesRegistry } from './delegated-roles.js';
import { PermissionService } from './permission.service.js';
import { PermissionsRepository } from './permissions.repository.js';

const DOC = fileURLToPath(new URL('../../../../docs/PERMISSIONS.md', import.meta.url));

/** The document cells of Appendix A for the five roles, to find every `?`. */
function docCells(): Map<string, string[]> {
  const appendix = readFileSync(DOC, 'utf8').split('## Appendix A')[1]!;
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

// FS-18 request item 5: one generated case per PERM id and role, read back through PermissionService from
// the seeded table (not from the data file), so the seed, the table and the rule are all under test.
describe('generated permission matrix (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  let service: PermissionService;
  const cases = matrix.PERM_IDS.flatMap((perm) =>
    matrix.MATRIX_ROLES.map((role) => [perm, role] as const),
  );

  beforeAll(async () => {
    db = await setUpTestDatabase();
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    await new SeedRunner('test', (fn) => uow.run(fn)).run([permissionMatrixSeed(ids)]);
    service = new PermissionService(
      uow,
      new PermissionsRepository(),
      new AuditWriter(),
      ids,
      new FixedClock('2026-12-20'),
      new DelegatedRolesRegistry(),
    );
  });
  afterAll(async () => {
    await db.drop();
  });

  it('has one case per PERM id and role O, S, M, Sr, A', () => {
    expect(cases).toHaveLength(matrix.PERM_IDS.length * 5);
  });

  it.each(cases)('%s as %s matches the seeded matrix', async (perm, role) => {
    const want = matrix.matrixCell(perm, role);
    const got = await service.check(role, perm);
    if (want.decision === 'allow')
      expect(got).toEqual({ allowed: true, scopeKind: want.scopeKind });
    else expect(got).toEqual({ allowed: false });
  });

  it('every ? cell of PERMISSIONS.md denies (D094 b)', async () => {
    let seen = 0;
    for (const [perm, cells] of docCells())
      for (const [i, role] of matrix.MATRIX_ROLES.entries())
        if (cells[i] === '?') {
          seen += 1;
          expect(await service.check(role, perm)).toEqual({ allowed: false });
        }
    expect(seen).toBeGreaterThan(0);
  });

  it('Store Head and Area Manager deny for every PERM id', async () => {
    for (const perm of matrix.PERM_IDS)
      for (const role of ['storehead', 'area'])
        expect(await service.check(role, perm)).toEqual({ allowed: false });
  });

  it('an unknown PERM id and an unknown role deny', async () => {
    expect(await service.check('admin', 'PERM-999')).toEqual({ allowed: false });
    expect(await service.check('nobody', 'PERM-010')).toEqual({ allowed: false });
  });
});
