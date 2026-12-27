# Plan: fs-38

Task ID for commits: `FS-38` (every commit, the plan commit included). Issue #229. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-37 merged). Phase 1 is this plan only; no code is changed. The request names `docs/plan-fs-37.md` as the plan file; that file is the FS-37 plan and stays untouched, so this plan is `docs/plan-fs-38.md`. SYNTHETIC DATA ONLY (D096, D097): no real name, number or list anywhere.

## Goal

- Problem: FS-37 loads the TDD team. Nothing loads the HR masterlist (the one-time list of all employees, D025, D022, D023). FS-38 adds one importer on the FS-31 framework, in the pattern of the FS-37 importer: a CSV copy of person and employee rows, a dry run and a review report, and a commit that creates persons and employees through their owning services, idempotent by `legacy_ref`. Matching is by HR number first, then by name and store; an ambiguous match goes to the review report and is never merged silently (D006). It is proven on synthetic copies only; Leo's real run and his signature on the real report wait for FS-40 (G-07 is not needed to build).
- Users: System Admin only, through the API, on development and staging.
- Scope (request items):
  1. An HR masterlist importer (kind `hr_employee`, already in the `import_batches.kind` CHECK): one batch per CSV copy, validation per row, a dry run and a review report (accepted, rejected with reason, possible duplicates by the D006 check).
  2. Matching by HR number first, then by name and store, with review for ambiguous matches; commit creates persons and employees (HR number kept as text, "9E-26" and a 12-digit number round-trip), idempotent by `legacy_ref`; duplicate persons are never merged silently.
  3. Counts and checksums: a report that reconciles source rows against accepted, rejected, matched, created and review counts, with a checksum of the source copy, so Leo can sign it. No users and no passwords are created.
  4. Backup before commit (the framework and FS-26, unchanged).
  5. History and audit rows in the same transaction as each write; audit holds ids and field names only; a failed row or failure mid-commit leaves nothing half done (the FS-31 single commit transaction).
  6. No personal data in logs: the FS-05 log-safety test and the redaction list are extended for each new field.
  7. Tests on clearly fake values only ("Test Person 001", HR numbers "TEST-0001", mobiles in the 0900 placeholder range).
  8. Status documents in the same PR: FS-38 row, PROJECT-STATE, CHANGELOG, PLAN section 15, DATA-MODEL and API-CONTRACT lines.
  9. Out of scope: web screens (FS-39), the TDD team import (FS-37), any real list or real personal data, field-level visibility, any new PERM id or PERMISSIONS change, any new dependency, any global error mapping change.
- Success: each request item has a named passing test; a re-run creates zero records; no user or password row is created; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks: the personal data model and an import (Risk: high). Matching reads names and store; a wrong tie-break could attach a row to the wrong person, so the plan never writes on an ambiguous match. The 5,000-row cap and the transaction advisory locks per row (PLAN section 15 item 22(h)) apply: the importer takes two locks per row, so the same file limit (2,000 rows) is documented. `import_rows.legacy_ref` stays unindexed (items 17(a), 19(d), 22(c)).
- Effort: L, one PR if the diff stays small; otherwise two, no stacked PRs: **PR 1 (API)** T1 to T4, **PR 2 (hardening and status)** T5 and T6, from `main` after PR 1 merges. No web screens.

### Leo decides (nothing is built before APPROVED)

- **L(a). Permission ids.** Option A (pick): reuse the FS-31 ids as FS-37 did: PERM-044 gates create, upload, validate, commit, reject and read, and the service refuses every role except System Admin on a `hr_employee` batch (the AMB-04 rule, as for `tdd_team`). No new PERM id, no PERMISSIONS change. Option B: a dedicated id (matrix seed change, Risk: high, separate OK).
- **L(b). Input row format.** Option A (pick): one UTF-8 CSV, at most 5,000 rows (the FS-31 cap), one row per employee. Required: `legacy_ref`, `first_name`, `last_name`, `mobile`, `hr_employee_no`, `location_ref` (LOC id), `position_ref` (POS id). Optional: `middle_name`, `suffix`, `birth_date`, `employment_type`, `agency_name`, `date_hired`. No `user_role`, `short_name` or password column (an account column is refused at upload). Store and position are matched by id, like FS-37. Option B: store and position by name (more lookup and ambiguity rules). The exact column names go into API-CONTRACT.
- **L(c). Schema.** Option A (pick): none. Kind `hr_employee` is already allowed by migration `0021`. No migration, no column, no index. The `import_rows.legacy_ref` index stays deferred and is recorded again in PLAN section 15.
- **L(d). Match rules and existing records.** Option A (pick): the framework key is `legacy_ref`; a row whose `legacy_ref` already made a record is `already_imported` and unchanged. Otherwise, in order: (1) HR number held by an active employee: if the name (first and last, normalised) is the same, the row is `matched` and is recorded without a write; if the name differs, the row is rejected with `DUPLICATE` on `hr_employee_no` and listed for review; (2) no HR number match: the D006 duplicate check by name and mobile, and by name and store when the person has an active assignment at the same location: one or more hits is `POSSIBLE_DUPLICATE` and the row is not created; (3) no match: create the person and the employee. An existing record is never updated and never merged; "update" is a review action by a person (FS-34 merge, FS-35 edit). Option B: the importer updates employee fields of a `matched` row through the owning service (needs `updateIn` on employees and a field-change rule; larger and Risk: high). Option C: treat a name-only match as a merge candidate and offer to merge in the report (reuses FS-34 merge; not silent; larger). Pick A.
- **L(e). The signed report.** Option A (pick): a read-only reconciliation block on the existing batch review response (`GET /api/v1/imports/:id`): source row count, accepted, rejected, matched, created, review counts that add up to the source count, and the SHA-256 checksum of the stored source copy (the hash is computed with Node's built-in crypto; no new dependency). Leo signs outside the system (the report text is his record); no signature field is stored. Option B: store a signature row (new table; schema change). Pick A.

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-38`, on branch `claude/fs-38`.

1. **T1 Rules (items 1, 2, 3).** `packages/shared/src/hr-masterlist-rules.ts`: the column contract (no account columns), the per-row check, the name normalisation and the match decision (a pure function over the row and the found records), the reconciliation counts and the invariant that the counts add up; exported from the shared index; shared tests. Check: shared tests (including "9E-26", a 12-digit number and the count invariant).
2. **T2 Importer (items 1, 2, 4, 5).** `apps/api/src/imports/importers/hr-employee.importer.ts`, registered in `imports.module.ts`; it reads active HR-number holders and name and store candidates through the owning services' read helpers (a small read-only helper may be added to the persons and employees services and repositories); commit creates the person and the employee through the existing `createIn` of each service in the framework transaction; no user is created. Check: `imports.hr.int.spec.ts`: happy path, rejected rows (bad mobile, unknown location, taken HR number with another name), a `matched` row recorded without a write, a possible duplicate listed and not created, re-run creates zero, rollback on a failing row leaves nothing, an account column is refused.
3. **T3 Reconciliation report (item 3).** The reconciliation block and the source checksum on the batch review response, `hr_employee` kind only; the checksum is read from the stored upload. Check: a test that the counts add up for a file with accepted, rejected, matched and review rows, and that the checksum equals the SHA-256 of the uploaded copy.
4. **T4 Log safety and audit (items 5, 6, 7).** Extend the FS-05 log-safety test and the redaction list for the new fields; a test that audit rows hold ids and field names only; the PERM list test names the routes with PERM-044. Check: those tests.
5. **T5 Contract and data docs (item 8).** `docs/API-CONTRACT.md` (columns, match outcomes, the reconciliation block, error codes), `docs/DATA-MODEL.md` (kind note), `docs/WORKFLOWS.md` only where the import rule needs a line. Check: docs lint in `npm test`.
6. **T6 Status documents (item 8).** FS-38 row, PROJECT-STATE paragraph, Recently merged and Next slices, `docs/CHANGELOG.md`, PLAN section 15 (the deferred index, the lock limit, "update is a review action", any gap found). Check: the full acceptance list.

Model plan: build sonnet; review opus (risk paths: personal data model, import); fix sonnet, opus on a second attempt

## Tests

- Shared (vitest): column contract, row check, match decision, reconciliation invariant. API integration (`npm run test:db`): the importer cases of T2, the reconciliation and checksum of T3, the log-safety and audit tests of T4. Synthetic data only; no real list in the repository. No web tests: there is no screen.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account, secret or paid service.

## Merge plan

- Branch `claude/fs-38`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Code does not merge. One PR at a time.
- Release policy: no deploy.
- Commits: `FS-38 T1: HR masterlist row and match rules`, and so on.

Risk: high
CI required: yes
Files in scope: apps/api/src/imports/, apps/api/src/persons/, apps/api/src/employees/, apps/api/src/observability/, apps/api/src/test-support/, packages/shared/src/, docs/plan-fs-38.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md, docs/DATA-MODEL.md, docs/WORKFLOWS.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Importer on the framework, dry run, review report with D006 duplicates | T1, T2 |
| 2. Match by HR number then name and store; idempotent create; no silent merge | T1, T2 |
| 3. Counts and checksum reconcile; no users or passwords | T1, T3 |
| 4. Backup before commit | T2 (framework, unchanged) |
| 5. History and audit in the same transaction, ids and field names only, no half-done commit | T2, T4 |
| 6. No personal data in logs, FS-05 test and redaction list extended | T4 |
| 7. Synthetic fake values only | T2, T4 |
| 8. Status documents in the same PR | T5, T6 |
| 9. Out of scope respected | Goal; Files in scope |
| Leo decides (a) PERM ids, (b) row format, (c) schema, (d) match and existing rows | L(a), L(b), L(c), L(d) |
| BLOCKED triggers (new PERM, schema, dependency, secret, error mapping, real data) | none needed with the picks; L(a) B and L(d) B would need a separate OK |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-31 framework, FS-37 importer, FS-34, FS-35 | READY | merged (PLAN, PROJECT-STATE) | |
| Kind `hr_employee` in the schema | READY | migration `0021` CHECK | no migration |
| Postgres 16 in CI | READY | `ci.yml` | |
| New dependency, secret, account, cost, PERM id | NOT REQUIRED | none planned | BLOCKED if one turns out to be needed |
| Real HR masterlist (G-07) | NOT REQUIRED for the build | out of scope | real run and Leo's signature only after FS-40 |

Owner checklist: reply `APPROVED` to take every pick (L(a) A, L(b) A, L(c) A, L(d) A, L(e) A), or `REVISE:` with the letters you change.

APPROVED by Leo on 2026-12-27 (picks L(a) A, L(b) A, L(c) A, L(d) A, L(e) A).

## Status

- Built T1 to T6 in one PR (#230), no migration. `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `check:deps`, `lint:layers` and `npm ls --all` exit 0 on the build head; no file mode 100755 added.
- Decisions as picked. Added to the plan's file list by need: none outside `Files in scope`.
- Known limits: PLAN section 15 item 23.
