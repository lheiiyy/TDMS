# Plan: fs-26

Task ID for commits: `FS-26` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-26, mapping rows 2-006 and 6-006 to 6-008), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK; each has a recommended option. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-20 merged, 81bccaa). Recorded decision (Leo): **G-02** keep 14 nightly backups (CFG-093 = 14), read from settings, never hard-coded; AO-05 stays open: the database only, uploaded files are out of scope (recorded in PLAN section 15).

## Goal

- Problem: there is no backup, no proof that a backup restores, no integrity check and no read-only mode, so a bad import or a failed migration cannot be recovered or even detected.
- Users: Admin (start a backup, list backups, run the integrity job, switch the maintenance flag); the system (nightly run). No other role.
- Scope (request items 1 to 8):
  1. **Backup service.** A full logical backup of every table in `public` (except the migration bookkeeping table, which is recorded in the manifest as the schema version) written through the FileStore port. Format: one gzip file of JSON lines per table inside one object, plus a manifest object (`created_at` from `Clock`, `schema_version` = latest applied migration, `trigger` nightly or on_demand, row count per table, `sha256` of the data object). Written in TypeScript with the existing `pg` driver (no `pg_dump`, no new dependency, no system binary). A read snapshot (`REPEATABLE READ`, read only) makes it consistent. An on-demand method (`BackupService.take(trigger, actor)`) is exported for the FS-31 import commit. Retention keeps the newest CFG-093 backups of the nightly and on-demand sets together (see L4), pruning only after a new backup is written and verified.
  2. **Nightly entry point.** A job handler `backup.nightly` registered with the existing job worker, plus `npm run backup:nightly -w apps/api` (a command the host can call). No schedule, cron job or service is created on Render or Neon; the scheduling steps are written in PLAN section 15 for Leo.
  3. **Restore drill.** `RestoreDrill` restores a backup into a clean, separate database (a database name given by the caller, never the main one; refused if it equals the main database) and proves that per-table row counts and the data `sha256` equal the manifest. It runs in CI against a throwaway database created on the CI Postgres service. There is no restore route and the app never restores into the main database.
  4. **Integrity job.** Read-only `IntegrityService.run()` returns a report with no automatic fix: (a) orphan foreign references (a generic check of every foreign key reported by the catalog, plus the polymorphic `owner`, `subject` and `record` references the schema holds without a FK); (b) broken `status_history` chains (each row's `from_status` equals the previous row's `to_status` for the same record, first row has none); (c) audit gaps (a business row with `row_version` above 1 or a status history row that has no matching audit row in the same request, and a gap in the audit sequence); (d) backup `sha256` mismatch (each stored backup is re-read and compared with its manifest); (e) ENT-005 files without an object is already covered by the FS-25 orphan report and is only linked, not repeated.
  5. **Maintenance flag.** A setting (existing settings versioning, no schema change) `maintenance_mode` (boolean, default off). While on, a global guard answers every write method (POST, PUT, PATCH, DELETE) with one clear error, and reads keep working. Exempt (so Admin cannot lock out recovery): `POST /api/v1/auth/sign-in`, sign-out and the maintenance switch itself.
  6. **Routes.** Every route carries an existing PERM id (see L1); audit rows (`BACKUP.CREATED`, `BACKUP.PRUNED`, `INTEGRITY.RUN`, `MAINTENANCE.CHANGED`) in the same transaction as the change; no new public route; `GET /health` and `GET /ready` unchanged.
  7. **Tests** (section Tests).
  8. **Status documents** in the same PR: the FS-26 row in the Slice status table (Done with the PR number), a PROJECT-STATE paragraph, "Recently merged" and "Next slices", `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 (open items: production backup target and credentials, host schedule, file backups AO-05, restore into production procedure), CONFIGURATION (CFG-093 added to the settings table, CD-22 closed, maintenance setting), API-CONTRACT (admin backup rows), ARCHITECTURE section 17 and the FileStore paragraph, and `db/migrations/README.md` only if a migration is added (none planned).
- Out of scope: any storage account, bucket, key, paid service or production credential; any schedule or setting on Render or Neon; file (upload) backup (AO-05); a restore route or any screen (the web screen for Admin is a later slice; FS-26 is API only); fixing a defect the integrity job finds; email alerts on failure; a new dependency; a schema change; a new PERM id; a new public route.
- Success: every request item has a named passing test; every acceptance command exits 0; CI green on the exact head.
- Risks: a backup that cannot be restored (mitigated by the restore drill in CI and the sha256 check); a backup that leaks personal data (it is written only to the configured FileStore, never returned in a response, and no real personal data exists before FS-33); the maintenance guard locking Admin out (exemptions above, and the flag can also be cleared by the setting through PERM-112); a large database exceeding memory (streamed per table in batches of 1,000 rows, gzip as a stream); a global write guard changing behaviour of every route (it is a no-op while the flag is off, tested).
- Effort: L. One PR; if the diff is too large to review, Code stops after T4 and proposes two PRs (backup, restore drill and nightly entry first; integrity job, maintenance flag and docs second); no stacked PRs.

### Leo decides

- **L1. PERM ids for the new routes (no new id, no matrix change).** The matrix has no backup or maintenance PERM id. Recommended (A): PERM-114 (Admin only) for `POST /api/v1/admin/backups` (take a backup), `GET /api/v1/admin/backups` (list with manifest summary), `POST /api/v1/admin/integrity` (run and return the report) and `GET /api/v1/admin/maintenance`, `PUT /api/v1/admin/maintenance` (switch, reason required). PERM-114 is worded "Admin edit with reason / delete / restore" and is the closest Admin-only id; its wording gets one clarifying line in PERMISSIONS only if you ask. Option B: PERM-112 (settings; the matrix has a `?` for Manager, so a Manager could take a backup). Option C: a new PERM id; that is BLOCKED until you approve a matrix change.
- **L2. Error code for the maintenance refusal.** An existing code exists, `LOCKED` (with `rule_id`), but it has no HTTP status in `ENVELOPE_STATUS`, so today it would answer 500. Recommended (A): add `LOCKED: 503` to `ENVELOPE_STATUS` in `apps/api/src/observability/all-exceptions.filter.ts` (the same kind of one-line mapping you approved for BLOCKED_BY_RULE in FS-24) and answer `LOCKED` with `rule_id: "MAINTENANCE"` and a plain message; this is a global error mapping change, so I will not build it without your OK. Option B: reuse `CONFIG_MISSING` (503, no mapping change) with a maintenance message; it reads wrongly in logs and clients. Option C: do not build item 5 in this slice.
- **L3. Where the backup objects are stored (FileStore key form).** The port only accepts keys of the form `files/FIL-nnnnnn`. Recommended (A): widen `assertStorageKey` to a second fixed form `backups/BKP-yyyymmddThhmmssZ-<trigger>.data.gz` and `.manifest.json` (the key is made from the clock and the trigger only, never from a client string; the `files/` rule is unchanged and the orphan report still lists only `files/` keys). This edits the FS-25 port in the same module and is a layer-internal change. Option B: a separate `BackupStore` port with its own adapters; more code and a second set of adapters. The production target (bucket, credentials) stays unselected either way; with `FILE_STORE_PROVIDER=off` a backup answers EXTERNAL and writes nothing.
- **L4. Retention and the on-demand backups.** Recommended (A): the newest CFG-093 (14) backups are kept counting nightly and on-demand together, newest first; an on-demand backup taken before an import can therefore push out an old nightly one, and a prune never runs when the new backup failed verification. Option B: keep 14 nightly backups and keep on-demand ones separately (their own count, needs a new setting; a scope addition).
- **L5. Maintenance flag storage and name.** Recommended (A): a registered setting `SYS.maintenance_mode` (boolean) through the existing settings service and bundle mechanism, so each change is versioned and audited (`MAINTENANCE.CHANGED` with reason). It is a technical key without a CFG number, as the FS-25 limits use a CFG key; no new CFG id is invented. Option B: register it as a new CFG id in CONFIGURATION (a document change you own).
- **Other points (no decision needed):** CFG-093 is registered in `setting-registry.ts` (integer, `positiveIntegerRule`, default 14 as seed data only); a missing value gives CONFIG_MISSING and no prune runs; backup, integrity and maintenance writes use audit rows in the same transaction; the integrity report lists at most 200 entries per check, as the FS-25 orphan report does; the restore drill needs `CREATE DATABASE` rights, which the CI Postgres superuser has, and is skipped with a clear message when `TEST_DATABASE_URL` is absent; a restore uses only INSERT into a database that has already been migrated by the in-repo runner (so the schema comes from migrations, never from the backup).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-26`, on branch `claude/fs-26`.

1. **T1 Pure rules (items 7, 1, 4).** `packages/shared/src/backup-rules.ts` (retention choice: keep the newest N, never prune below 1, never prune when the newest failed; manifest build and compare; backup key parsing, L3) and `integrity-rules.ts` (history chain check, audit coverage check, report shape and the 200-entry cap), tests, export in `index.ts`. Check: unit tests pass for retention (fewer than N, exactly N, more than N, N missing gives CONFIG_MISSING, a failed newest), manifest mismatch on one count or one hash, each integrity rule with a planted defect; `npm run lint:layers` exits 0.
2. **T2 Settings (items 1, 5).** CFG-093 and `SYS.maintenance_mode` in `apps/api/src/settings/setting-registry.ts`. Check: integration test registers, reads, changes with audit, and CONFIG_MISSING when CFG-093 is unset.
3. **T3 Backup service and store key form (items 1, 2).** `apps/api/src/backup/` (repository reading with `pg` in a read-only snapshot, `BackupService`, retention, `backup.nightly` job handler, `apps/api/src/scripts/backup-nightly.ts`), `apps/api/src/files/file-store.port.ts` (L3 key form), `apps/api/package.json` script (no new dependency). Check: integration tests with the fake and local adapters: a backup writes the data and manifest objects, the manifest counts equal the table counts, the sha256 matches, a failed write leaves no manifest, retention keeps the newest 14 and prunes the rest, a prune never runs after a failed backup, `provider=off` answers EXTERNAL.
4. **T4 Restore drill (item 3).** `apps/api/src/backup/restore-drill.ts` and `restore-drill.int.spec.ts`. Check: the drill creates a throwaway database, runs the migrations, restores, and the counts and sha256 equal the manifest; it refuses the main database name; a tampered data object (one flipped byte) fails the drill; the throwaway database is dropped in `afterAll`.
5. **T5 Integrity job (item 4).** `apps/api/src/integrity/` (repository, service, job handler `integrity.daily`), `integrity.int.spec.ts`. Check: a clean database gives an empty report; a planted orphan reference, a broken history chain, an audit gap and a backup whose bytes no longer match each appear in the report; nothing is modified (row counts and `row_version` unchanged).
6. **T6 Controller, PERM wiring and maintenance guard (items 5, 6).** `apps/api/src/backup/backup.controller.ts` and the maintenance guard registered in `app.module.ts`, `apps/api/src/observability/all-exceptions.filter.ts` (only under L2 A), `apps/api/src/authz/perm-registry.spec.ts`. Check: endpoint tests per role (Admin allowed; every other role and a missing session refused); while the flag is on a write answers the maintenance error and a read answers 200; sign-in and the switch itself still work; `GET /health` and `GET /ready` unchanged; the PERM registry test lists the new routes; no new public route; audit rows exist in the same transaction (rollback proof: a forced failure rolls back the flag change and its audit row together).
7. **T7 Docs and status (item 8).** PLAN section 15 and the FS-26 row, PROJECT-STATE (row, paragraph, "Recently merged", "Next slices"), CHANGELOG, CONFIGURATION, API-CONTRACT, ARCHITECTURE section 17 and the FileStore paragraph, `.env.example` only if a new variable is added. Check: `npm test` passes; docs checks pass; the FS-26 row says Done with the PR number.

Model plan: build sonnet; review opus (high risk); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `backup-rules.test.ts` and `integrity-rules.test.ts` (retention, manifest compare, key form, each integrity rule with a planted defect).
- Integration (`apps/api`, CI Postgres, `npm run test:db`): settings, backup service and retention, restore drill on a throwaway database, integrity job with planted defects, maintenance guard and endpoints per role, PERM registry test, audit and rollback proof.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI green on the exact head. Nothing needs an external account; nothing runs against Render, Neon or any bucket.

## Merge plan

- Branch `claude/fs-26`; merge method: merge commit (not squash); conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, then the owner proxy audit and the merge under Rules v2 (Leo's option B, 2026-12-21). Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-26`, for example `FS-26 T1: backup and integrity rules (G-02, CFG-093)`.

Risk: high
CI required: yes
Files in scope: apps/api/src/backup/, apps/api/src/integrity/, apps/api/src/files/, apps/api/src/settings/setting-registry.ts, apps/api/src/scripts/, apps/api/src/authz/perm-registry.spec.ts, apps/api/src/observability/, apps/api/src/app.module.ts, apps/api/package.json, packages/shared/src/, docs/plan-fs-26.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/CONFIGURATION.md, docs/API-CONTRACT.md, docs/ARCHITECTURE.md, docs/PERMISSIONS.md, .env.example

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Backup service through the FileStore port, manifest, on-demand call for FS-31, retention by CFG-093 | T1, T2, T3, L3, L4 |
| 2. Nightly entry point; no schedule on Render or Neon; scheduling steps in PLAN section 15 | T3, T7 |
| 3. Restore drill into a clean separate database, counts and manifest match, in CI, no restore route | T4 |
| 4. Integrity job, read-only, planted defects caught, no fixes | T1, T5 |
| 5. Maintenance flag, writes refused with a clear error, reads work, existing error mapping or BLOCKED | T2, T6, L2, L5 |
| 6. Existing PERM ids, audit in the same transaction, no new public route | T6, L1 |
| 7. Unit tests in packages/shared, integration tests in CI | T1 to T6, Tests |
| 8. Status documents including PLAN section 15 items | T7 |
| G-02 decision (14, from settings, AO-05 open, database only) | T2, T3, T7 |
| Acceptance (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `check:deps`, `lint:layers`, `npm ls --all`, no 100755, CI green, `FS-26` commits) | all tasks, Tests, Merge plan |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| Postgres 16 in CI | READY | `ci.yml` service `postgres:16`, `TEST_DATABASE_URL` | the restore drill creates a throwaway database on it |
| `pg_dump` in CI | NOT REQUIRED | not used; backup is written in TypeScript with `pg` | avoids a system binary |
| FileStore port and local adapter | READY | FS-25 (`apps/api/src/files/`) | key form change under L3 |
| Production backup target (bucket, credentials) | NEEDS SETUP | none selected | Leo; blocks production use only, not this slice |
| Host schedule (Render or Neon) | NEEDS SETUP | none created, by design | Leo; steps go in PLAN section 15 |
| File (upload) backup, AO-05 | NOT REQUIRED | out of scope by decision | stays open in PLAN section 15 |
| Browser tests, external APIs, costs | NOT REQUIRED | API only, no screen | |

Owner checklist: answer L1 to L5 (or reply `APPROVED` to take every recommended option; L2 A needs your explicit OK because it is a global error mapping change); later, pick the backup storage target and set the host schedule.

AWAITING APPROVAL
