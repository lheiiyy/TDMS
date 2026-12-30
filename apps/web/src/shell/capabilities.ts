// Capability helpers for the shell (FS-27b). Pure: no I/O, no roles. The API stays the authority:
// a hidden item is also denied by the API (FS-27a integration tests).
import type { Capability } from '../auth/client';

/** True when the capability list holds the PERM id. An empty or missing list holds nothing. */
export function canSee(capabilities: readonly Capability[] | undefined, perm: string): boolean {
  return capabilities?.some((c) => c.perm === perm) ?? false;
}

/** The PERM ids behind the Admin screens (docs/PERMISSIONS.md; the same ids the API routes use). */
export const PERM = {
  users: 'PERM-110',
  settings: 'PERM-112',
  audit: 'PERM-113',
  backups: 'PERM-114',
  matrix: 'PERM-118',
  masterData: 'PERM-061',
  imports: 'PERM-044',
  people: 'PERM-061',
} as const;
