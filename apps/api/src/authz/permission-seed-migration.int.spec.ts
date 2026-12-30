import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { permissionMatrix as matrix } from '@tdms/shared';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { MATRIX_SEED_EFFECTIVE_FROM } from './permission-matrix.seed.js';
// @ts-expect-error plain ESM tool script without types
import { render } from '../../../../tools/gen-permission-seed.mjs';

const MIGRATION = new URL(
  '../../../../db/migrations/0026_permission_matrix_seed.up.sql',
  import.meta.url,
);
const DOWN = new URL(
  '../../../../db/migrations/0026_permission_matrix_seed.down.sql',
  import.meta.url,
);

// FS-40-PERMSEED T2 and T3: migration 0026 loads the matrix, equals the shared data, is idempotent and never
// overwrites a later Admin edit (a row with a later effective_from).
describe('migration 0026 permission matrix seed (integration, real PostgreSQL)', () => {
  let db: TestDatabase;
  const rows = () =>
    db.prisma.$queryRawUnsafe<
      {
        id: string;
        role_code: string;
        permission_code: string;
        scope_kind: string;
        decision: string;
      }[]
    >(
      `select id, role_code, permission_code, scope_kind, decision from role_permissions order by id`,
    );
  const num = async (sql: string) =>
    Number((await db.prisma.$queryRawUnsafe<{ n: bigint }[]>(sql))[0]!.n);
  const sql = readFileSync(MIGRATION, 'utf8');

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('the committed file is exactly what the generator renders from the matrix data', () => {
    expect(sql).toBe(render());
  });

  it('every PERM id and matrix role has one row equal to the shared matrix; no Store Head or Area Manager row', async () => {
    const all = await rows();
    expect(all).toHaveLength(matrix.PERM_IDS.length * matrix.MATRIX_ROLES.length);
    for (const perm of matrix.PERM_IDS) {
      for (const role of matrix.MATRIX_ROLES) {
        const hit = all.filter((r) => r.role_code === role && r.permission_code === perm);
        expect(hit).toHaveLength(1);
        const cell = matrix.matrixCell(perm, role);
        expect(hit[0]!.decision).toBe(cell.decision);
        expect(hit[0]!.scope_kind).toBe(cell.scopeKind);
      }
    }
    expect(all.some((r) => r.role_code === 'storehead' || r.role_code === 'area')).toBe(false);
  });

  it('writes one audit row and moves the RPM counter past the seeded ids', async () => {
    expect(
      await num(`select count(*) n from audit_log where action = 'PERMISSION_MATRIX.SEEDED'`),
    ).toBe(1);
    const total = matrix.PERM_IDS.length * matrix.MATRIX_ROLES.length;
    expect(
      await num(`select last_value n from id_counters where prefix = 'RPM' and year = 0`),
    ).toBe(total);
    expect((await rows()).at(-1)!.id).toBe(`RPM-${String(total).padStart(6, '0')}`);
  });

  it('a second run changes nothing (rows, counters, audit)', async () => {
    const before = await rows();
    await db.prisma.$executeRawUnsafe(sql);
    expect(await rows()).toEqual(before);
    expect(
      await num(`select count(*) n from audit_log where action = 'PERMISSION_MATRIX.SEEDED'`),
    ).toBe(1);
    expect(
      await num(`select last_value n from id_counters where prefix = 'RPM' and year = 0`),
    ).toBe(before.length);
  });

  it('a later Admin edit stays in force after a re-run', async () => {
    const seeded = (await rows()).find(
      (r) => r.role_code === 'officer' && r.permission_code === 'PERM-110',
    )!;
    const flipped = seeded.decision === 'allow' ? 'deny' : 'allow';
    await db.prisma.$executeRawUnsafe(
      `insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
       values ('RPM-900001', 'officer', 'PERM-110', 'all', '${flipped}', '2027-01-01T00:00:00Z', '${seeded.id}')`,
    );
    await db.prisma.$executeRawUnsafe(sql);
    const latest = await db.prisma.$queryRawUnsafe<{ decision: string }[]>(
      `select decision from role_permissions where role_code = 'officer' and permission_code = 'PERM-110'
       order by effective_from desc limit 1`,
    );
    expect(latest[0]!.decision).toBe(flipped);
    expect(
      await num(
        `select count(*) n from role_permissions where effective_from = '${MATRIX_SEED_EFFECTIVE_FROM}'::timestamptz`,
      ),
    ).toBe(matrix.PERM_IDS.length * matrix.MATRIX_ROLES.length);
  });
});

// FS-40-PERMSEED: the down runs on its own database, because it removes the seeded rows.
describe('migration 0026 down (integration, real PostgreSQL)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await setUpTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it('keeps a superseded seed row and the Admin edit, removes the other seed rows and turns the guard back on', async () => {
    const [seeded] = await db.prisma.$queryRawUnsafe<{ id: string }[]>(
      `select id from role_permissions where role_code = 'officer' and permission_code = 'PERM-110'`,
    );
    await db.prisma.$executeRawUnsafe(
      `insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from, supersedes_id)
       values ('RPM-900001', 'officer', 'PERM-110', 'all', 'deny', '2027-01-01T00:00:00Z', '${seeded!.id}')`,
    );

    await db.prisma.$executeRawUnsafe(readFileSync(DOWN, 'utf8'));

    const left = await db.prisma.$queryRawUnsafe<{ id: string }[]>(
      `select id from role_permissions order by id`,
    );
    expect(left.map((r) => r.id)).toEqual([seeded!.id, 'RPM-900001']);
    await expect(db.prisma.$executeRawUnsafe(`delete from role_permissions`)).rejects.toThrow(
      /insert-only/,
    );
    await expect(
      db.prisma.$executeRawUnsafe(`update role_permissions set decision = 'allow'`),
    ).rejects.toThrow(/insert-only/);
  });
});
