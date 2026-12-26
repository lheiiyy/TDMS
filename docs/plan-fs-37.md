# Plan: fs-37

Task ID for commits: `FS-37` (every commit, the plan commit included). Issue #227. Repo confirmed: lheiiyy/tdms, started from updated `main`. Phase 1 is this plan only; no code is changed. SYNTHETIC DATA ONLY (D096, D097): no real name, number or list anywhere.

## Goal

- Problem: FS-31 built the import framework, FS-32 loaded the master lists, and FS-34, FS-35 and FS-21 built persons, employees and users. Nothing yet loads the TDD team itself. FS-37 adds one importer on the FS-31 framework that reads a CSV copy of person, employee and user rows, gives a dry run and review report, and on commit creates persons, employees and users through their owning services, idempotent by `legacy_ref`. It is proven on synthetic copies only; Leo's real run waits for FS-40 (G-07 is not needed to build).
- Users: System Admin only, through the API, on development and staging. Same decision path as FS-32: the kind is not `trainee`, so the FS-31 Admin rule applies and this plan changes none of it.
- Scope (request items):
  1. A TDD team importer (one batch, one CSV with person, employee and user columns per row): validation per row, a dry run and a review report (accepted, rejected with reason, possible duplicates by the D006 check).
  2. Commit creates persons, employees (HR number kept as text, "9E-26" and a 12-digit number round-trip) and users through the existing services, idempotent by `legacy_ref` (a re-run creates nothing). A possible duplicate person is never merged silently; it goes to the review report and the row is not created (D006; merge only by confirmation, FS-34).
  3. One-time temporary passwords for imported users: returned once in the commit response only; never stored in clear, never logged, never in the audit row, the review report or the batch rows; the user must change it at first sign-in (FS-21).
  4. Backup before commit, as FS-31 and FS-26 already require (no change).
  5. History and audit rows in the same transaction as each write; audit holds ids and field names only (FS-34 rule). A failed row or a failure mid-commit leaves nothing half done (the FS-31 single commit transaction).
  6. No personal data in logs: the FS-05 log-safety test and the redaction list are extended for each new field.
  7. Tests on clearly fake values only ("Test Person 001", HR numbers "TEST-0001", mobiles in the 0900 placeholder range).
  8. Status documents in the same PR: FS-37 row, PROJECT-STATE, CHANGELOG, PLAN section 15 (new gaps), DATA-MODEL and API-CONTRACT lines.
  9. Out of scope: web screens (FS-39), HR masterlist import (FS-38), any real list or real personal data, field-level visibility, any new PERM id or PERMISSIONS change, any new dependency, any global error mapping change.
- Success: each request item has a named passing test; a re-run creates zero records; no password appears in the database, a log, an audit row or a report; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks: users and passwords, the personal data model and an import (Risk: high). The owning services open their own transaction today, so the importer needs a transaction-bound create on each (L3). The sign-in handle `users.hr_employee_no` is digits only (PLAN section 15 item 20(b)), so a row with a non-digit HR number can be a person and an employee but not a user; the importer rejects the user part of such a row with a clear code and records the gap.
- Effort: M. One PR if the diff stays small; otherwise two, no stacked PRs: **PR 1 (API)** T1 to T4, **PR 2 (hardening and status)** T5 and T6, from `main` after PR 1 merges. No web screens.

### Leo decides (nothing is built before APPROVED)

- **L(a). Permission ids.** Recommended (A): reuse the FS-31 ids unchanged (PERM-044 for create, upload, validate, commit and read; PERM-045 intent for verify, commit and reject as FS-31 built it). No new PERM id and no PERMISSIONS change. Option B: a dedicated id for the TDD import (a matrix seed change and a PERMISSIONS row; Risk: high and a separate OK). Pick A.
- **L(b). Input row format and required columns.** One UTF-8 CSV, at most 5,000 data rows (the FS-31 cap), one row per team member. Required: `legacy_ref`, `first_name`, `last_name`, `mobile`, `hr_employee_no`, `location_ref` (LOC id), `position_ref` (POS id). Optional: `middle_name`, `suffix`, `birth_date`, `employment_type`, `agency_name`, `date_hired`, `user_role` (one of the five T&D roles; blank means no user), `short_name` (required when `user_role` is given). Recommended (A): ids for location and position, so the synthetic copy is built from the FS-32 synthetic master data and the importer needs no name matching. Option B: match store and position by name (more lookup rules and ambiguity). Pick A. The exact column names are written in API-CONTRACT.
- **L(c). Schema.** The import kind needs a name. Option A (recommended): kind `tdd_team`, migration `0025_import_tdd_team` (up and down) widens the CHECK on `import_batches.kind`, the same one-line change as `0022` (FS-32 S1); no new table, column or index. This is a schema change beyond DATA-MODEL's table list, so it needs your explicit OK. Option B: reuse kind `other` (no migration), but every `other` batch would then mean a TDD import and FS-38 loses a clean separation. Pick A. No column and no index beyond that: the `import_rows.legacy_ref` index (PLAN section 15 items 17(a), 19(d)) stays deferred; a 5,000-row batch makes about 15,000 lookups, which the FS-32 timing note covers for synthetic volumes, and it is recorded again as an open item.
- **L(d). Temporary passwords and existing rows.** Recommended (A): reuse `generateTemporaryPassword` and the FS-21 hash; the commit response carries a `temporary_passwords` list of `{legacy_ref, user_id, temporary_password}`, sent with `Cache-Control: no-store`, only for users created in this call; the plain value lives in memory for that request, is never written to `import_rows`, the batch summary, the audit rows or any log, and a repeat commit answers the existing result without passwords (an Admin resets a lost one with FS-21 `users.resetPassword`). Rows whose `legacy_ref` already made a record are `already_imported` (unchanged, FS-31 rule). A new `legacy_ref` whose HR number is held by an active employee, or whose user short name is taken, is rejected with `DUPLICATE` on that column and never updated. A possible duplicate person (D006) is rejected with `POSSIBLE_DUPLICATE` and listed in the review report with the matching person ids only. Option B: store an encrypted copy of the passwords for later display (rejected: needs a key and a store).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-37`, on branch `claude/fs-37`.

1. **T1 Kind, schema and rules (items 1, 2, 3).** Migration `0025_import_tdd_team` (up and down); `packages/shared` `import-rules.ts` adds kind `tdd_team`; a pure column contract and per-row check (names, mobile and date shape, HR number text rule, user role and short name rule) in `packages/shared`; shared tests. Check: shared tests; migration up and down in `npm run test:db`; `tools/migrate.int.test.mjs` and `schema-lint.int.spec.ts` lists updated.
2. **T2 Transaction-bound creates (items 2, 5).** `createIn(tx, body, actor)` on the persons, employees and users-admin services (the existing body extracted; `create` calls it, same audit, history and `row_version` rules; the users variant takes a prepared password hash). Check: existing service and HTTP tests unchanged and green; one test per service that `createIn` rolls back with the caller's transaction.
3. **T3 The importer and one-time passwords (items 1 to 5).** `apps/api/src/imports/importers/tdd-team.importer.ts`, registered in `imports.module.ts`; validation reads location, position and HR-number state; the D006 check through the persons service; `findExisting` by `legacy_ref` key; commit creates person, employee and optional user in order inside the framework transaction; the framework carries an in-memory secret on the created record into the commit response only (a small, additive change to `importer.port.ts`, `imports.service.ts` and the commit response; `Cache-Control: no-store`). Check: `imports.tdd.int.spec.ts`: happy path, rejected row (bad mobile, unknown location, taken HR number), possible duplicate listed and not created, re-run creates zero and returns no passwords, rollback on a failing row leaves nothing, "9E-26" and a 12-digit number round-trip, a non-digit HR number with a user role is rejected on `user_role`.
4. **T4 Log safety and secrecy tests (items 3, 6).** Extend the FS-05 log-safety test and the redaction list for the new fields (names, mobile, birth date, passwords); a test that the database, the batch summary, `import_rows`, `audit_log` and captured logs hold no password after a commit; the PERM list test names the routes with PERM-044. Check: those tests.
5. **T5 Contract and data docs (items 7, 8).** `docs/API-CONTRACT.md` (import section: columns, the `temporary_passwords` field, error codes), `docs/DATA-MODEL.md` (kind list), `docs/WORKFLOWS.md` only where the import rule needs a line. Check: docs lint in `npm test`.
6. **T6 Status documents (item 8).** FS-37 row, PROJECT-STATE paragraph, Recently merged and Next slices, `docs/CHANGELOG.md`, PLAN section 15 (the digits-only handle gap, the deferred index, the AMB-04 note, any gap found). Check: the full acceptance list.

Model plan: build sonnet; review opus (risk paths: migration, users and passwords, personal data); fix sonnet, opus on a second attempt

## Tests

- Shared (vitest): the new kind, column contract and row check. API integration (`npm run test:db`): migration up and down, the importer file listed in T3, `createIn` rollback, the secrecy and log-safety tests of T4. Synthetic data only; no real list in the repository. No web tests: there is no screen.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account, secret or paid service.

## Merge plan

- Branch `claude/fs-37`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Code does not merge. One PR at a time.
- Release policy: no deploy.
- Commits: `FS-37 T1: tdd_team kind, schema and row rules`, and so on.

Risk: high
CI required: yes
Files in scope: apps/api/src/imports/, apps/api/src/persons/, apps/api/src/employees/, apps/api/src/admin/, apps/api/src/observability/, apps/api/src/database/schema-lint.int.spec.ts, apps/api/src/test-support/, db/migrations/, tools/migrate.int.test.mjs, packages/shared/src/, docs/plan-fs-37.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md, docs/DATA-MODEL.md, docs/WORKFLOWS.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Importer on the framework, dry run and review report with D006 duplicates | T1, T3 |
| 2. Commit creates persons, employees (text HR number), users; idempotent; no silent merge | T2, T3 |
| 3. One-time temporary passwords, never stored, logged or audited | T3, T4 |
| 4. Backup before commit | T3 (framework, unchanged) |
| 5. History and audit in the same transaction, ids and field names only, no half-done commit | T2, T3 |
| 6. No personal data in logs, FS-05 test and redaction list extended | T4 |
| 7. Synthetic fake values only | T3, T4 |
| 8. Status documents in the same PR | T5, T6 |
| 9. Out of scope respected (no screens, no FS-38, no new PERM, no dependency, no error mapping change) | Goal; Files in scope |
| Leo decides (a) PERM ids, (b) row format, (c) schema, (d) passwords and existing rows | L(a), L(b), L(c), L(d) |
| BLOCKED triggers (new PERM, schema, dependency, secret, error mapping, real data) | L(c) asked; none of the others needed |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-31 framework, FS-32 importers, FS-34, FS-35, FS-21 | READY | merged (PLAN, PROJECT-STATE) | |
| Postgres 16 in CI | READY | `ci.yml` | |
| Schema change (L(c)), `createIn` (T2), in-memory secret path (T3) | NEEDS SETUP | L(c), L(d) | Leo's OK before the build |
| New dependency, secret, account, cost, PERM id | NOT REQUIRED | none planned | BLOCKED if one turns out to be needed |
| Real TDD team list (G-07) | NOT REQUIRED for the build | out of scope | real run only after FS-40 |

Owner checklist: reply `APPROVED` to take every recommended option (L(a) A, L(b) A, L(c) A, L(d) A), or `REVISE:` with the letters you change.

APPROVED by Leo (owner proxy, issue #227) on 2026-12-26, L(a) to L(d) option A.

## Status

Built on `claude/fs-37`: T1 to T6 (commits `FS-37 T1` to `FS-37 T6`). Deviations from the plan: (1) the review report lists a possible duplicate as `POSSIBLE_DUPLICATE` on `mobile` without person ids (the FS-31 row problem has a column and a code only; the ids are read with the existing duplicate check; PLAN section 15 item 22(b)); (2) a repeated commit is a `CONFLICT` (the batch is already `recorded`), not a replay of the result; (3) the `createIn` rollback test lives in `imports.tdd.int.spec.ts`. Test results are in the PR body.
