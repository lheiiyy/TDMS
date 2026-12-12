import { permissionMatrix as matrix } from '@tdms/shared';
import type { IdService } from '../database/id.service.js';
import type { Seed } from '../database/seed/seed-runner.js';

/** The instant the seeded matrix takes effect. Fixed, so the seed is idempotent and never reads the clock. */
export const MATRIX_SEED_EFFECTIVE_FROM = '2026-12-12T00:00:00Z';

/**
 * Permission seed (FS-18, request item 1): one explicit allow or deny row for every PERM id and each of
 * the roles O, S, M, Sr and A, read from the matrix data (PERMISSIONS Appendix A, D094). No Store Head or
 * Area Manager row: those roles have no cells and are denied. Idempotent: a role and PERM id that already
 * has its seed row is skipped, so a second run changes nothing. The runner refuses production (FS-09).
 */
export function permissionMatrixSeed(ids: IdService): Seed {
  return {
    name: 'permission-matrix',
    run: async (tx) => {
      for (const perm of matrix.PERM_IDS) {
        for (const role of matrix.MATRIX_ROLES) {
          const found = await tx.$queryRaw<{ id: string }[]>`
            select id from role_permissions
            where role_code = ${role} and permission_code = ${perm}
              and effective_from = ${MATRIX_SEED_EFFECTIVE_FROM}::timestamptz`;
          if (found.length > 0) continue;
          const cell = matrix.matrixCell(perm, role);
          const id = await ids.allocate('RPM', undefined, tx);
          await tx.$executeRaw`
            insert into role_permissions
              (id, role_code, permission_code, scope_kind, decision, effective_from)
            values (${id}, ${role}, ${perm}, ${cell.scopeKind}, ${cell.decision},
              ${MATRIX_SEED_EFFECTIVE_FROM}::timestamptz)`;
        }
      }
    },
  };
}
