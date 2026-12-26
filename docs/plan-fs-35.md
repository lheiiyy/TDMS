# Plan: fs-35

Task ID for commits: `FS-35` (every commit, the plan commit included). Issue #221. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-34 merged: #219, #220). SYNTHETIC DATA ONLY (D096, D097): no real person, name or number in code, tests, fixtures, screenshots or docs. Risk: high (schema, permissions use, personal data model). Items marked **Leo decides** need Leo's OK; each has a recommended pick.

## Goal

- Problem: employees (ENT-022) and employee assignments (ENT-023) do not exist yet. FS-35 builds the employment record on top of persons (FS-34): schema, API, HR number kept as text, history and audit, and the merge rule for employees and users (PLAN section 15 item 19(g)). No deactivation approval (FS-36), no import (FS-37), no web screens (FS-39), no field-level visibility, no PERMISSIONS change.
- Users: System Admin through the API. Development and staging only, synthetic employees.
- Scope (request items):
  1. **Schema.** `db/migrations/0024_employees.up.sql` with `.down.sql` and a rollback note: `employees` (EMP-nnnnnn, MUT: `person_id` unique FK, `hr_employee_no` TEXT, `location_id`, `position_id`, `employment_type`, `agency_name`, `status` (`active` or `deactivated`, the two system statuses of CFG-014), `date_hired`, `regularization_date`, `date_separated`, `legacy_ref`, MUT columns, `row_version`) and `employee_assignments` (ASG-nnnnnn, APP: `employee_id`, `location_id`, `position_id`, `effective_from`, `effective_to`, `reason`, `created_at`, `created_by`). Foreign keys to `persons`, `locations`, `positions`. Beyond DATA-MODEL: see L3. The "brand" of an assignment is the brand of its location; "store" is a location; ENT-022 and ENT-023 hold no station column, so none is added (L5).
  2. **API.** `POST /api/v1/employees`, `GET /api/v1/employees` (cursor list, active only unless `include_inactive=true`), `GET /api/v1/employees/:id`, `PATCH /api/v1/employees/:id` (edit with `row_version`), `POST /api/v1/employees/:id/deactivate` and `/reactivate` (reason required), `POST /api/v1/employees/:id/assignments` (add) and `POST /api/v1/employees/:id/assignments/:assignmentId/end-date`. Admin writes only, existing PERM ids (L1). Never deleted; a deactivated employee leaves active lists and keeps its history. Same envelope, error codes, base repository and id service as FS-28, FS-29 and FS-34.
  3. **HR number round trip.** Stored as TEXT, never coerced; `"9E-26"` and a 12-digit value come back exactly as sent. Uniqueness among active employees by a partial unique index (L2, L3).
  4. **History and audit.** Field history (ENT-118) on `employees` and audit rows (ENT-117) in the same transaction as each write; audit rows hold ids and field names only (as FS-34 L4). Assignments are their own history (ENT-023); their changes are audited the same way.
  5. **Merge rule for employees and users (item 19(g)).** L4: a person merge moves the employee and the user link to the survivor inside the merge transaction, or refuses; merge stays only by confirmation.
  6. **Log safety.** The FS-05 log-safety test and the redaction list gain `hr_employee_no`, `agency_name` and the person name fields as they appear on employee routes.
  7. **Tests** on clearly fake values only (list under Tests).
  8. **Status documents** in the same PR as each change: the FS-35 row, PROJECT-STATE paragraph and top paragraphs, `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 (items 19(c) updated, 19(g) closed, new gaps added), DATA-MODEL (schema note and the HR number format) and API-CONTRACT (the new routes).
  9. **Out of scope:** deactivation approval workflow and the reassignment queue hook (FS-36), imports (FS-37), web screens (FS-39), field-level visibility, any new PERM id or PERMISSIONS change, any new dependency, any global error mapping change, real personal data, deploy.
- Success: every request item has a named passing test; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0 on the exact head; no file mode 100755 added; CI `test` and `e2e` green on the exact head; every commit starts with `FS-35`.
- Risks: the HR number contradicting the data model text "digits only" (L2); a merge changing history (single transaction, nothing deleted, tested); personal data in logs (tested); a new route without a PERM id (the FS-18 PERM test lists every route); the person merge route (FS-34 code) now calls the employee and user services, a cross-module change (named in Files in scope; approved by this plan).
- Effort: L. Two PRs, no stacked PRs: **PR 1** schema, rules, employee API, assignments (T1 to T4); **PR 2** merge rule, log safety, closure (T5 to T7). PR 2 branches from `main` after the PR 1 merge.

### Leo decides

- **L1 (request a). AMB-04: who adds or edits a single employee, and which PERM ids.** Recommended (A): only System Admin, as the matrix says (HR import is Admin; single add `?`); existing ids only, same as persons: read and list = PERM-061, create, edit, add and end-date assignment = PERM-110, deactivate and reactivate (reason required) = PERM-114. AMB-04 stays open; nothing is widened. Option B: add Person / Employee PERM ids (a PERMISSIONS change, BLOCKED until you approve). Option C: let Manager and Senior also add and edit (needs AMB-04 answered).
- **L2. HR number format.** DATA-MODEL ENT-022 says "digits only", but the request needs `"9E-26"` and `"TEST-0001"` to round trip as text. Recommended (A): TEXT, 1 to 20 characters, no spaces, any other characters allowed, compared exactly (no case or numeric folding); DATA-MODEL ENT-022 is changed to match. The sign-in handle `users.hr_employee_no` stays digits only, so an employee with a non-digit HR number cannot become a user until that is decided (new gap in section 15). Option B: keep digits only (then `"9E-26"` is refused, which fails the request). Option C: digits plus a free text alias in `person_aliases` (HR_NO type), no change to ENT-022.
- **L3 (request c). Columns and indexes beyond ENT-022 and ENT-023.** Recommended (A): one partial unique index `employees (hr_employee_no) where status = 'active'` (request item 3), one index `employees (location_id)` and one `employee_assignments (employee_id, effective_from)`; no other column. `employment_type` is free text up to 40 characters (no list: values TBD in the model). Option B: also a `deactivation_reason` column (smaller history, bigger schema; the reason is already kept in the audit and history rows).
- **L4 (request b). Merge rule for employees and users (item 19(g)).** Recommended (A), smallest change that keeps history: inside the existing merge transaction, if the merged-away person has an employee or a user and the survivor has none, the link is moved to the survivor (`employees.person_id`, `users.person_id`), with one history row and one audit row each; if both persons have an employee, or both have a user, the merge is refused with the fixed VALIDATION message and nothing is written (a human resolves it first). Nothing is deleted. Option B: leave the links, and every reader follows `merged_into_id` (no extra writes, but every future reader must follow the link and two employees could point at one human). Option C: refuse any merge when either person has an employee or a user (safest, least useful).
- **L5. Station and brand columns.** The request lists brand, location, store, position and station; DATA-MODEL holds only `location_id` and `position_id` (a store is a location, the brand comes through the location). Recommended (A): follow the model, add no station column (station belongs to certifications, ENT-071). Option B: add `station_id` to assignments (a schema change beyond the model).
- **L6 (request d). Duplicate check on edit and reactivate (item 19(f)).** Recommended (A): defer. An employee edit never changes the person name or mobile, so it cannot create a duplicate; the person PATCH and reactivate gap stays open as item 19(f) for a later slice. Option B: add the FS-34 rule (exclude self) to the person PATCH and reactivate, a change to FS-34 code (about 40 lines, one more test group).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-35`, on branch `claude/fs-35` (PR 2 on a new branch from updated `main`). Read first: the FS-34 persons module and `person-rules.ts`, migration 0023, the FS-28 and FS-29 repository, guard, audit-writer and history-writer code; reuse them, no second path.

1. **T1 Schema (item 1; L2, L3, L5).** `db/migrations/0024_employees.up.sql` and `.down.sql` (rollback note: safe only while no employee row exists on a shared database), `EMP` and `ASG` counters through the existing id service, schema lint and schema integration test, and `tools/migrate.int.test.mjs` expectation updates. Commit: `FS-35 T1: employees and assignments schema`.
2. **T2 Pure rules (items 2, 3).** `packages/shared/src/employee-rules.ts`: HR number validation (text, no coercion), assignment window rules (no overlap, new start after the open one, end-date once and not before start, not future dated), deactivate and reactivate eligibility. No I/O, no clock. Table-driven tests. Commit: `FS-35 T2: employee rules`.
3. **T3 Create, read, edit, deactivate (items 2, 3, 4; L1).** `apps/api/src/employees/` (controller, service, repository, module): list, get, create, edit with `row_version`, deactivate, reactivate; PERM markers per L1; audit rows (ids and field names only) and history rows in the same transaction; HR number round trip tests. Commit: `FS-35 T3: employees API`.
4. **T4 Assignments (item 2).** Add assignment (closes the open one the day before, updates the current location and position of the employee in the same transaction) and end-date. Ends PR 1 with status rows "PR 1 of 2". Commit: `FS-35 T4: employee assignments`.
5. **T5 Merge rule (item 5; L4).** Extend `POST /api/v1/persons/:id/merge` (FS-34) to move or refuse the employee and user links through the employee and user services' public methods (no cross-repository access); history and audit rows; preview shows the planned moves. Commit: `FS-35 T5: person merge moves employee and user links`.
6. **T6 Log safety (item 6).** Extend the FS-05 test and the redaction list; assert no HR number, agency name or person value in logs, error messages or audit rows across every new route and failure path. Commit: `FS-35 T6: employee log safety`.
7. **T7 Docs and closure (item 8).** Status documents, DATA-MODEL, API-CONTRACT, PERM test lists the new routes, PLAN section 15. Check: the full acceptance list. Commit: `FS-35 T7: status documents`.

Model plan: build sonnet; review opus (high risk: schema, permissions, personal data); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): HR number rules, assignment window rules, eligibility. Integration (`npm run test:db`, values such as "Test Person 001", "09000000001", HR numbers "TEST-0001", "9E-26", a 12-digit string): create; read; list active only and `include_inactive`; HR number round trip exactly as sent; duplicate active HR number refused (409) and allowed after deactivation; one employee per person; edit with stale `row_version` conflict; deactivate and reactivate with reason; no delete route; history and audit rows in the same transaction (roll back together on failure); assignment add closes the open one, overlap and future date refused, end-date once; employee list and read carry no person value in logs; merge moves employee and user to the survivor, merge refused when both persons have an employee or both a user, merge preview shows the moves and writes nothing; permission denied for Officer, Supervisor, Manager, Senior on writes (per L1) and for no-session; the FS-18 PERM test lists every new route; log-safety test over all routes.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-35`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Risk: high, so Code does not merge. One PR at a time.
- Release policy: no deploy.
- Commits: `FS-35 T1: employees and assignments schema`, and so on. Status document updated in the same PR: `docs/PROJECT-STATE.md`.

Risk: high
CI required: yes
Files in scope: db/migrations/, apps/api/src/employees/, apps/api/src/persons/, apps/api/src/auth/, apps/api/src/app.module.ts, apps/api/src/database/, apps/api/src/observability/, apps/api/src/authz/, packages/shared/src/, tools/migrate.int.test.mjs, docs/plan-fs-35.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/DATA-MODEL.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Schema 0024, HR number TEXT, status, person link, assignments with dates, FKs, down file and rollback note | T1, L2, L3, L5 |
| 2. API: create, read, list, edit, deactivate, reactivate, add and end-date assignment, Admin only, never deleted | T3, T4, L1 |
| 3. HR number round trip "9E-26" and 12 digits; active uniqueness | T2, T3, L2, L3 |
| 4. Field history and audit in the same transaction, ids and field names only | T3, T4 |
| 5. Merge rule for employees and users (19(g)), by confirmation only | T5, L4 |
| 6. No personal data in logs, FS-05 test extended | T6 |
| 7. Synthetic fake test values only | Tests |
| 8. Status documents in the same PR | T7 |
| 9. Out of scope respected (FS-36, FS-37, FS-39, no PERM change, no dependency, no error mapping change) | Scope item 9 |
| 10. Leo decides (a) AMB-04 | L1 |
| 11. Leo decides (b) merge rule | L4 |
| 12. Leo decides (c) extra columns and indexes | L3 |
| 13. Leo decides (d) duplicate check on edit and reactivate | L6 |
| 14. Acceptance commands, no 100755, CI green, `FS-35` commits, at most two PRs, no stacked PRs, no web screens | Tests, Merge plan, Effort |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-34 persons merged, gate signed, synthetic data only | READY | #219, #220, D096, D097 | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| Existing PERM ids for employees | NEEDS SETUP | no Employee-specific id in PERMISSIONS | L1: Leo picks; A needs no change |
| HR number format vs DATA-MODEL "digits only" | NEEDS SETUP | ENT-022 text | L2: Leo picks; A edits the model line |
| New PERM id, new dependency, new error code | NOT REQUIRED | request forbids them | BLOCKED if found needed |
| Secrets, accounts, hosting, costs | NOT REQUIRED | API and database only | |

Owner checklist: reply `APPROVED` to take every recommended option (L1 A, L2 A, L3 A, L4 A, L5 A, L6 A).

APPROVED by lheiiyy on 2026-12-26 (issue #221, every recommended pick: L1 A, L2 A, L3 A, L4 A, L5 A, L6 A).

## Status

- PR 1 of 2 (T1 to T4): built. T3 and T4 share one commit because the employee service, repository and controller carry both. Tests: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` (76 suites, 1179 tests), `npm run check:deps`, `npm run lint:layers`, `npm ls --all` all exit 0 locally.
- PR 2 of 2 (T5 to T7): built on branch `claude/fs-35-pr2` from `main` after the PR 1 merge (PR #222, 19ca048). T5 person merge moves or refuses the links; T6 log-safety test for the employee routes and `agency` on the redaction list; T7 status documents.
