# Plan: fs-31

Task ID for commits: `FS-31` (every commit, the plan commit included). Issue #203. Repo confirmed: lheiiyy/tdms, started from updated `main` (2a80f6e; FS-30 merged). Phase 1 is this plan only; no code is changed. Risk: high (new tables, permissions, audit actions).

## Goal

- Problem: WF-009 and ENT-047 describe a controlled import with a review step, but nothing is built. FS-32 (first importer) and FS-37 (TDD team import) need the framework first.
- Users: System Admin runs imports. Trainee imports are verified by a FLAG-001 holder (D037, PERM-045). Synthetic data only (FS-33 gate): no real employee or trainee data in any environment.
- Scope (request items):
  1. **Batches and rows (ENT-047).** `import_batches` (`IMP-`) and `import_rows` (`IMR-`): kind, file, status (`uploaded`, `validated`, `previewed`, `submitted`, `verified`, `rejected`, `recorded`), counts, raw values as text, validation result, decision (accept, fix, skip), created record type and id, `legacy_ref`.
  2. **Review.** List rows with their status and errors; fix or skip a row before submit; nothing is saved to target tables until every row is valid or skipped (WF-009).
  3. **Dry run.** Validate and preview what a commit would create, skip or reject, with no write to any target table.
  4. **Idempotent `legacy_ref`.** Every imported row carries `legacy_ref`; a re-run finds the existing record by `(kind, legacy_ref)` and creates no duplicate; the review report lists the row as already imported.
  5. **Backup before commit (AD-14).** A backup through the FS-26 `BackupService` is taken before a commit; no backup, no commit.
  6. **Review report.** Counts per status and the list of rejected rows with row number and error code (never the raw values of a rejected row in the audit log or logs).
  7. **Import review screen (responsive).** Batch list, batch detail with row table, fix and skip, submit, verify, commit, reject; at 360, 768 and 1280 px; actions shown from `/me` capabilities and role-checked again by the API.
  8. **Tests** per item above; **status documents** in the same PRs.
- Out of scope: any real importer (FS-32, FS-37), real data, spreadsheet (xlsx) parsing, the jobs queue for large files, deploy, any change to authentication, sessions or existing permission cells beyond L2.
- Success: every request item has a named passing test; re-running the same synthetic file creates zero new records; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks: a migration (down file included); permission cells; writing to owning services with the acting user's authority (SL-12); a half-committed batch (one transaction per batch, audit rows in the same transaction); backup size on free tier.
- Effort: L. Two PRs, no stacked PRs: **PR 1 (API)** T1 to T3; **PR 2 (web)** T4 to T6. PR 2 branches from `main` after the PR 1 merge.

### Leo decides (not built before APPROVED)

- **L1. New tables.** `import_batches` and `import_rows` in migration `0021` (with `.down.sql`), fields from ENT-047; row ids `IMR-` per batch; unique `(kind, legacy_ref)` lookup done in the importer, not a global constraint. Recommended (A): build as ENT-047 says. Option B: one table with rows as JSON (rejected: no row-level fix, skip or audit).
- **L2. Permissions.** PERM-044 (submit) and PERM-045 (verify, commit, reject; FLAG-001) already exist in PERMISSIONS.md; the matrix cell for Admin on PERM-044 is `?`. Recommended (A): no new PERM id; set PERM-044 to Y for Admin (permission change, in `permission-matrix.ts` and PERMISSIONS.md); start, upload, validate, fix, skip, list and submit use PERM-044; verify, commit and reject use PERM-045. Non-trainee kinds (stores, HR, history) are committed by an Admin holding PERM-044 after review; the trainee kind needs a FLAG-001 holder who is not the submitter (AMB-12 as decided: no). Option B: a new PERM id for Admin imports (more change, clearer matrix).
- **L3. Upload format.** Recommended (A): CSV (UTF-8) only, parsed by a small pure parser in `packages/shared`, no new dependency; the file is kept through the FileStore port. Option B: xlsx (needs a new approved dependency; not recommended).
- **L4. Sync or job.** Recommended (A): validate and commit run inside the request with a row cap of 5,000 per batch (more is refused with VALIDATION). Option B: jobs queue (`import.validate` is kind J in API-CONTRACT): larger, defer to FS-32 if real files need it.
- **L5. Routes.** Recommended (A): `POST /api/v1/imports`, `POST /imports/{id}/upload`, `.../validate` (dry run), `GET /imports`, `GET /imports/{id}`, `GET /imports/{id}/rows`, `PATCH .../rows/{rowId}` (fix or skip, with `row_version`), `POST .../submit`, `.../verify`, `.../commit`, `.../reject` (reason). Existing envelope and error codes only; no global error mapping change.
- **L6. Audit actions.** Recommended (A): `IMPORT.STARTED`, `.UPLOADED`, `.VALIDATED`, `.ROW_FIXED`, `.ROW_SKIPPED`, `.SUBMITTED`, `.VERIFIED`, `.COMMITTED`, `.REJECTED` (API-CONTRACT §8.8; WF-009 names `.RECORDED`, kept as the committed state), all added to the sensitive list; row values are never written to the audit log, only ids and counts.
- **L7. Backup trigger.** Recommended (A): add trigger value `pre-import` to the backup rules in `packages/shared` (a small rule change, no calculation). Option B: reuse `manual`.

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-31`, on branch `claude/fs-31` (PR 2 on a new branch from updated `main`).

1. **T1 Schema, rules and CSV parser (items 1, 3).** Migration `0021_import_framework.up.sql` and `.down.sql`; `packages/shared` rules: status transitions, row validation result type, CSV parser, `legacy_ref` key rule. Check: shared unit tests; migration up and down in `npm run test:db`.
2. **T2 Repository, service and importer port (items 1 to 4, 6).** `apps/api/src/imports/`: repository (only place with SQL), `ImportService` (start, upload to FileStore, validate as dry run, fix, skip, submit, report), `ImporterPort` registry with a synthetic test importer for tests only, idempotent `legacy_ref` lookup. Check: integration tests for dry run (no target write), re-run (zero new records), rejected rows in the report.
3. **T3 Controller, permissions, audit, backup before commit (items 2, 5).** Routes of L5 with PERM-044 and PERM-045 and the FLAG-001 check, audit rows in the same transaction, commit through the owning service with the acting user, `BackupService.take` before commit, one transaction per batch. Check: API integration tests for each role (Admin, Officer, Supervisor, FLAG-001 holder, submitter verifying own), commit without backup refused, rollback leaves no records. PERM test (FS-18) updated. Ends PR 1: status rows "PR 1 of 2".
4. **T4 Web client and review screen (item 7).** `apps/web/src/imports/`: typed client calls, batch list, batch detail with row table, fix and skip form, action buttons from `/me` capabilities, states (loading, empty, error, denied, conflict), nav item. Check: component tests per state and action.
5. **T5 e2e at three widths (items 7, 8).** `apps/web/e2e/imports.e2e.ts` at 360, 768 and 1280 px: upload a synthetic CSV, review, fix, skip, commit, re-run shows no duplicates; a role without the screen. Check: `npm run e2e`.
6. **T6 Status documents (item 8).** FS-31 row, PROJECT-STATE paragraph, Recently merged and Next slices, `docs/CHANGELOG.md`, PLAN section 15, API-CONTRACT, DATA-MODEL schema note, PERMISSIONS. Check: the full acceptance list.

Model plan: build sonnet; review opus (risk path: migrations and permissions); fix sonnet, opus on a second attempt

## Tests

- Shared (vitest): status transitions, CSV parser edge cases (quotes, empty cells, bad encoding), `legacy_ref` key. API integration (`npm run test:db`): migration up and down, dry run writes nothing, re-run creates nothing, rejected rows in the report, permissions per role, FLAG-001 and submitter rule, backup before commit, transaction rollback, audit rows with no row values. Web (vitest): screen states and actions. e2e (Playwright, CI `e2e`): three widths. Synthetic data only.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-31`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, and the owner's audit; Risk: high, so Leo taps Merge himself. One PR at a time. Code does not merge.
- Release policy: no deploy.
- Commits: `FS-31 T1: import schema, rules and CSV parser`, and so on.

Risk: high
CI required: yes
Files in scope: apps/api/src/imports/, apps/api/src/app.module.ts, apps/api/src/authz/, apps/api/src/database/, apps/api/src/backup/, db/migrations/, packages/shared/src/, apps/web/src/imports/, apps/web/src/shell/, apps/web/e2e/, docs/plan-fs-31.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md, docs/DATA-MODEL.md, docs/PERMISSIONS.md, docs/screens/fs-31/

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Batches and rows | T1, T2 |
| 2. Review (list, fix, skip) | T2, T3, T4 |
| 3. Dry run | T1, T2 |
| 4. Idempotent `legacy_ref`, no duplicates on re-run | T2, T5 |
| 5. Backup before commit | T3 |
| 6. Review report lists rejected rows | T2, T4 |
| 7. Responsive review screen, three widths, API role checks | T3, T4, T5 |
| 8. Tests, status documents, no real data | T1 to T6 |
| 9. Leo decides list; no build before APPROVED; at most two to three PRs | L1 to L7, Goal |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-26 backup, FS-25 FileStore, FS-29 and FS-30 patterns | READY | merged (PR #190, FS-25, #162, #201, #202) | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| New tables, PERM cell, backup trigger, audit actions | NEEDS SETUP | L1, L2, L6, L7 | Leo's OK before the build |
| New dependency, secrets, accounts, costs | NOT REQUIRED | L3 A keeps CSV, no dependency | BLOCKED if xlsx is chosen without OK |
| Production backup target (FS-26 item 13a) | UNVERIFIED | open item for Leo | tests use the fake or local store |

Owner checklist: reply `APPROVED` to take every recommended option (L1 A to L7 A), or `REVISE:` with the letters you change.

APPROVED by Leo on 2026-12-24 (issue #203; L1 A to L6 A as recommended; L7 changed to B by Leo's CONTINUE on 2026-12-24, see Status).

## Status

PR 1 of 2 (API, T1 to T3) merged (PR #204, 9fb77ff). PR 2 of 2 (web, T4 to T6) built on `claude/fs-31-web`: the Imports screen, nav item, unit tests (`imports.test.tsx`), e2e at three widths (`imports.e2e.ts`), the two NIT tests from the review of PR 1, and the status documents. Web unit 380 pass, Playwright Chromium 181 pass after the review rounds (corrected in FS-32 PR 2; the screenshots are committed in `docs/screens/fs-31/`), `imports.int.spec.ts` 22 pass.

Decisions applied:
- L1 A: migration `0021_import_framework` (up and down), tables `import_batches` and `import_rows`.
- L2 A: no new PERM id. PERM-044 Admin cell `?` is now `Y` (`permission-matrix.ts`, `matrix-admin-rules.ts` question cells, `PERMISSIONS.md`). Every import route carries PERM-044; PERM-045 (FLAG-001 only) is a matrix cell that is deny with a qualifier, so the service applies it to verify, commit and reject (trainee kind: FLAG-001 holder who did not submit; other kinds: Admin).
- L3 A: CSV only, a small parser in `packages/shared`, no dependency. The body is JSON `{file_name, csv}`.
- L4 A: sync, at most 5,000 data rows per batch (more is refused with VALIDATION).
- L5 A: the 11 routes (`/api/v1/imports`); row fix, skip and accept are one `PATCH .../rows/:rowId`.
- L6 A, adjusted: nine `IMPORT.*` audit actions, ids, counts and codes only (never cell values). Only `IMPORT.REJECTED` joins the sensitive list (it has a user reason); the other eight carry no user reason, and the writer would refuse them with `VALIDATION` if they were listed. Reported as a deviation.
- L7 B (Leo, 2026-12-24): the commit takes its backup with the existing `on_demand` trigger; `apps/api/src/files/` is untouched except `files.module.ts`, which now exports `FilesRepository` (round 3). The `pre_import` trigger is deferred to a small later slice (two file-store pattern lines plus `backup-rules.ts`).

Deviations (reported in the PR):
1. `tools/migrate.int.test.mjs` (outside `Files in scope`) lists the migrations and tables, so it gained `0021` and the two tables; no logic change.
2. `apps/api/src/database/schema-lint.int.spec.ts` (inside scope) lists the MUT tables, the foreign key columns and the trigger rule for the new tables.
3. Round 3 (Leo, CONTINUE A, 2026-12-24): the uploaded CSV is stored through the FileStore as L3 A / T2 approved. Touched outside the scope: `apps/api/src/files/files.module.ts` (exports `FilesRepository`, one line). The link is a `files` row (`owner_record_type` `import_batch`, `owner_record_id` the batch id, `kind` `import_csv`, `mime` `text/csv`); no new column, table, dependency or PERM id. The audit rows never carry the file id. A row fix changes `import_rows.raw` only; the stored original stays intact (tested). The orphan report lists the `import_batch` owner type as unregistered (unchecked), as it does for any type nobody registered. `file_id` stays reserved and unused.
4. The status `previewed` exists in the table and the rules but is not entered: the dry run answer is the preview, and the batch goes `uploaded` to `validated`.
5. The JSON body limit of every route except the file upload is the Express default (100 kb); `apps/api/src/startup/upload-body-limit.ts` is outside the scope. A larger CSV is refused with the framework's error before it reaches the service. Raising the limit for the import upload route is an open item (PLAN section 15).

Tests (PR 1): `import-rules.test.ts` (shared), `imports.int.spec.ts` (22 tests: upload, dry run with no target write, review report, fix and skip, RULE-091, commit with backup, re-run creates nothing, rollback, backup failure, roles and FLAG-001, visibility, reject, no raw values in the audit log), `schema-lint.int.spec.ts`, `tools/migrate.int.test.mjs`.

## Review round 1 fixes (PR 1)

- Row cap: upload, validate and commit now use bulk statements (rows in groups of 1,000, one counter statement for the row IDs) and an explicit 120 s transaction timeout (`UnitOfWork.run(fn, {timeoutMs})`). The cap stays at 5,000 rows; a test uploads, validates and commits 5,000 rows. Note: the upload route keeps the 100 kb JSON body limit, so a real 5,000-row file must average under about 20 bytes a row until the limit is raised (open item, `startup/` is outside this slice).
- FLAG-001 sees only `kind = 'trainee'` batches (`canSee` and the list SQL), with tests.
- The uploader cannot verify, commit or reject their own import (RULE-010), for any kind.
- Concurrent commits: a per-kind advisory lock (`pg_advisory_xact_lock`) inside the commit transaction; a test holds the lock and shows the second commit waits, then finds the record.
- `Object.hasOwn` replaces `in` for the unknown-column check.
- Seeded databases: the Admin cell of PERM-044 changed in `permission-matrix.seed.ts` (only used on an empty database). On a database that is already seeded, an Admin applies the change with the matrix editor (`PUT /api/v1/admin/permission-matrix`, PERM-118): set PERM-044 for Admin to Allow, scope all, with a reason.
- Documents: PERMISSIONS (row 98 cell, section 6 and AMB-12 now decided), API-CONTRACT (table row of 8.8 and the `import.validate` version column).
