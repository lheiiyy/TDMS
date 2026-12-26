# Plan: fs-34

Task ID for commits: `FS-34` (every commit, the plan commit included). Issue #218. Repo confirmed: lheiiyy/tdms, started from updated `main` (131bf2d; FS-33b merged, personal-data gate signed, D096, D097). SYNTHETIC DATA ONLY: no real person, name or number in code, tests, fixtures, screenshots or docs. Risk: high (schema, permissions use, personal data model). Items marked **Leo decides** need Leo's OK; each has a recommended pick.

## Goal

- Problem: persons (ENT-020) and person aliases (ENT-021) do not exist yet; `users.person_id` is nullable text with no foreign key until `persons` exists (DATA-MODEL, FS-14 note). FS-34 builds the identity anchor: schema, API, the duplicate check D006, merge only by confirmation, and log safety. No Employee table (FS-35), no web screens (FS-39), no field-level visibility (later PERMISSIONS slice), no PERMISSIONS change.
- Users: System Admin through the API. Development and staging only, synthetic persons.
- Scope (request items):
  1. **Schema.** One plain SQL migration `0023_persons.up.sql` with `.down.sql` and a rollback note: `persons` (PER-nnnnnn, MUT: `first_name`, `middle_name`, `last_name`, `suffix`, `mobile` text, `birth_date` date null, `legacy_ref` text null, `is_active`, `created_at`, `updated_at`, `created_by`, `updated_by`, `row_version`) and `person_aliases` (PAL-nnnnnn, APP: `person_id` FK, `alias_type` TEMP or HR_NO, `value` text, `valid_from`, `valid_to`, `created_at`, `created_by`). The `users.person_id` foreign key is added in the same migration (the column is nullable and empty today, so it is safe). Beyond DATA-MODEL: one column and no index, see L3.
  2. **Person create and read.** `POST /api/v1/persons`, `GET /api/v1/persons` (cursor list, active only unless `includeInactive=true`), `GET /api/v1/persons/:id`, `PATCH /api/v1/persons/:id` (edit with `row_version`), `POST /api/v1/persons/:id/deactivate` and `/reactivate` (reason required). Never deleted; a deactivated person is left out of active lists and keeps its history. Same envelope, error codes and base repository as FS-28 and FS-29.
  3. **Aliases.** `POST /api/v1/persons/:id/aliases` (type, value, `valid_from`, optional `valid_to`), `POST /api/v1/persons/:id/aliases/:aliasId/end-date` (sets `valid_to`; only once; not before `valid_from`). No remove route. An overlapping window for the same type and value is refused.
  4. **Duplicate check D006.** On create, a pure rule in `packages/shared` compares normalised name plus normalised mobile (plus birth date when both sides have one). A hit returns the possible matches with the existing conflict error code and writes nothing. The caller may repeat the create with `confirmNotDuplicate: true` and a reason; the audit row records the override. No automatic merge. Also `POST /api/v1/persons/duplicate-check` (read only, same rule) for the later match prompts (FS-39).
  5. **Merge only by confirmation.** `POST /api/v1/persons/:id/merge` with `{ intoId, reason, confirm }`. Without `confirm: true` it is a preview only (returns both persons and their `row_version` values, writes nothing). With `confirm: true` it needs both `row_version` values (stale means conflict), a written reason, and an Admin; in one transaction it deactivates the merged-away person, sets `merged_into_id` to the survivor, and writes one audit row and history rows. Nothing is deleted. Self-merge and merging into an inactive or already merged person are refused. Aliases stay on the person that holds them; readers follow `merged_into_id`. No other table references a person yet, so no re-pointing is needed (FS-35 owns that rule for employees).
  6. **No personal data in logs.** No name, mobile, birth date or alias value in application logs, error messages (the failure envelope text is a fixed message per code), the audit `old`/`new` summary or `reason` handling. Audit rows (ENT-117) carry person ids and changed field names only. History rows (ENT-118, table marked F, DATA-MODEL) keep old and new field values, as the data model and the gate (item 4) require; history is an internal table and is not returned by any new route. The FS-05 log-safety test and the redaction list are extended to person fields.
  7. **Tests** on synthetic values only (list under Tests).
  8. **Status documents** in the same PR as each change: the FS-34 row, PROJECT-STATE paragraph and top paragraphs, `docs/CHANGELOG.md`, `docs/PLAN.md` section 15, and DATA-MODEL (schema note for the added column and migration `0023`) and API-CONTRACT (the new routes) where a line is needed.
  9. **Field-level visibility** is not built; PERMISSIONS is not changed; no new PERM id (L1 uses existing ids only).
- Out of scope: employees and assignments (FS-35), deactivation approvals (FS-36), imports (FS-37), web screens (FS-39), field-level visibility, retention or erasure, any real personal data, deploy, any new dependency, any global error mapping change.
- Success: every request item has a named passing test; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head; every commit starts with `FS-34`.
- Risks: personal data leaking into logs (tested, redaction list); a duplicate rule too strict or too loose (pure rule, table-tested, rule columns decided in L2); merge corrupting history (single transaction, tested, no delete); a new route without a PERM id (the FS-18 PERM test must list every route); the matrix has no Person-specific PERM id (L1).
- Effort: L. Two PRs, no stacked PRs: **PR 1** schema, create, read, edit, deactivate, aliases, duplicate check (T1 to T4); **PR 2** merge, log safety, remaining tests, closure (T5 to T7). PR 2 branches from `main` after the PR 1 merge.

### Leo decides

- **L1. Which existing PERM ids gate persons, and who confirms a merge.** The matrix (PERMISSIONS section 8, Person / Employee) gives view to O S M Sr A (and SH, AM in scope), create and edit `?` (AMB-04, single add) and Admin for deactivation and correction with reason. No Person-specific PERM id exists, and a new id is not allowed without your OK. Recommended (A), existing ids only, Admin writes only (so AMB-04 stays open and nothing is widened): read and duplicate-check = PERM-061 (view scope as master data: O S M Sr A); create, edit, add alias, end-date alias = PERM-110 (Admin); deactivate, reactivate and merge preview and confirm = PERM-114 (Admin edit with reason, reason required). Only a System Admin previews and confirms a merge. Option B: add `PERM-12x` rows "Person view/create/merge" (a PERMISSIONS change, BLOCKED until you approve). Option C: let M and Sr create persons too (needs AMB-04 answered).
- **L2. Duplicate-match rule (D006).** Recommended (A): names compared after trim, collapse of inner spaces and case-fold (no accent stripping, no extension); `mobile` stored as digits only, with a Philippine `+63` or `63` prefix on a 12-digit number rewritten to the `09` form, so `0900 000 0001` and `+63 900 000 0001` match; a hit is the same first and last name (middle name and suffix ignored) with the same normalised mobile, and when both sides have a birth date it must also be equal; same mobile alone or same name alone is not a hit. Option B: also hit on same mobile with a different name (stricter, more false hits). The stored mobile is the normalised form; DATA-MODEL says only "text".
- **L3. Columns and indexes beyond ENT-020 and ENT-021.** Recommended (A): exactly one added column, `persons.merged_into_id` (nullable, FK to `persons`), needed to "link" a merged-away person (request item 5); plus two plain indexes that serve the duplicate check and alias lookup only: `persons (lower(last_name), lower(first_name), mobile)` and `person_aliases (alias_type, value)`. No `legacy_ref` index (PLAN section 15 item 17 stays open for FS-37). Option B: no extra column; the link lives only in the history and audit rows (smaller schema, harder to read).
- **L4. Audit values.** Recommended (A): audit rows hold ids and field names only, never values (history keeps the values, as the model requires). Option B: audit `old`/`new` with values (more complete, but personal data in the audit view).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-34`, on branch `claude/fs-34` (PR 2 on a new branch from updated `main`). Read first: the FS-19, FS-21 and FS-28/29 repository, guard, audit-writer and history-writer code; reuse them, no second path.

1. **T1 Schema (item 1, L3).** `db/migrations/0023_persons.up.sql` and `.down.sql` (rollback note: safe only while no person row exists on a shared database), ID counters for `PER` and `PAL` through the existing id service, schema lint and schema integration test (constraints, FKs, indexes, `users.person_id` FK). Commit: `FS-34 T1: persons and aliases schema`.
2. **T2 Pure rules (items 4, 5; L2).** `packages/shared/src/person-rules.ts`: name and mobile normalisation, duplicate match, alias window rules (overlap, end-date), merge eligibility. No I/O, no clock. Table-driven tests. Commit: `FS-34 T2: person rules`.
3. **T3 Create, read, edit, deactivate (item 2; L1).** `apps/api/src/persons/` (controller, service, repository, module): list, get, create, edit, deactivate, reactivate; PERM markers per L1; audit rows (ids and field names only) and history rows in the same transaction. Commit: `FS-34 T3: persons API`.
4. **T4 Aliases and duplicate check (items 3, 4).** Alias add and end-date routes; create returns possible matches and needs `confirmNotDuplicate` plus reason to proceed; read-only `duplicate-check` route. Ends PR 1 with status rows "PR 1 of 2". Commit: `FS-34 T4: aliases and duplicate check`.
5. **T5 Merge by confirmation (item 5).** `POST /persons/:id/merge`: preview, then confirm with reason and both `row_version` values, one transaction, audit and history rows, `merged_into_id`, deactivation. Commit: `FS-34 T5: merge by confirmation`.
6. **T6 Log safety (item 6).** Extend the FS-05 log-safety test and the redaction field list to person fields; assert no person value appears in logs, error messages or audit rows across every new route and failure path. Commit: `FS-34 T6: person log safety`.
7. **T7 Docs and closure (item 8).** Status documents, DATA-MODEL schema note, API-CONTRACT routes, PERM test lists the new routes, PLAN section 15. Check: the full acceptance list. Commit: `FS-34 T7: status documents`.

Model plan: build sonnet; review opus (high risk: schema, permissions, personal data); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): normalisation, duplicate hit and miss, alias overlap and end-date, merge eligibility. Integration (`npm run test:db`, synthetic values such as "Test Person 001" and "09000000001"): create; read; list active only and `includeInactive`; duplicate hit (409, nothing written); duplicate miss; birth date mismatch is not a hit; override with `confirmNotDuplicate` recorded; alias add, overlap refused, end-date once, no remove route; merge preview writes nothing; merge without `confirm` or reason refused; merge stale `row_version` conflict; merge audit and history rows; merged-away person inactive and linked, not deleted; deactivated person leaves active lists but keeps history; reactivate; permission denied for Officer, Supervisor, Manager, Senior on writes (per L1) and for no-session; the FS-18 PERM test lists every new route; log-safety test over all routes.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-34`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Risk: high, so Code does not merge. One PR at a time.
- Release policy: no deploy.
- Commits: `FS-34 T1: persons and aliases schema`, and so on. Status document updated in the same PR: `docs/PROJECT-STATE.md`.

Risk: high
CI required: yes
Files in scope: db/migrations/, apps/api/src/persons/, apps/api/src/app.module.ts, apps/api/src/database/, apps/api/src/observability/, apps/api/src/authz/, packages/shared/src/, docs/plan-fs-34.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/DATA-MODEL.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Schema ENT-020, ENT-021, plain SQL, rollback note, no Employee table | T1 |
| 2. Person create and read, existing PERM ids, deactivate only | T3, L1 |
| 3. Aliases with validity window, end-date, never removed | T4 |
| 4. Duplicate check D006, no silent create, no auto merge | T2, T4, L2 |
| 5. Merge only by confirmation, reason, audit, history, link, no delete | T5 |
| 6. No personal data in logs, FS-05 test extended | T6, L4 |
| 7. Synthetic tests (create, read, hit, miss, alias, merge, audit, deactivate, denied, log safety) | T2 to T6, Tests |
| 8. Status documents in the same PR | T7 |
| 9. No field-level visibility, no PERMISSIONS change, new PERM id as "Leo decides" | Scope, L1 |
| 10. Leo decides (a) PERM ids and merge confirmer | L1 |
| 11. Leo decides (b) duplicate-match columns and format | L2 |
| 12. Leo decides (c) columns and indexes beyond the model | L3 |
| 13. Acceptance commands, no 100755, CI green, `FS-34` commits, at most two PRs, no web screens, synthetic only | Tests, Merge plan, Effort |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-33 gate signed, synthetic data only | READY | PR #217, D096, D097 | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| Existing PERM ids for persons | NEEDS SETUP | no Person-specific id in PERMISSIONS | L1: Leo picks; A needs no change |
| New PERM id, new dependency, new error code | NOT REQUIRED | request forbids them | BLOCKED if found needed |
| Secrets, accounts, hosting, costs | NOT REQUIRED | API and database only | |

Owner checklist: reply `APPROVED` to take every recommended option (L1 A, L2 A, L3 A, L4 A).

APPROVED by Leo on 2026-12-26 (issue #218; every recommended option L1 A, L2 A, L3 A, L4 A).

## Status

- PR 1 of 2 built (T1 to T4), merged (PR #219, 2026-12-26, 86ea37b). Added to the scope by Leo's CONTINUE on issue #218: `tools/migrate.int.test.mjs` (expectation updates only: migration 0023 and the two tables; the two-step down in the 0022 refusal test). PERM-061 as named for reads, so Officer and Supervisor cannot read persons for now (PLAN §15 item 19).
- Deviations: request body names are snake_case (`confirm_not_duplicate`, `include_inactive`) like the other routes; a duplicate hit answers CONFLICT with a fixed message and the matches come from `POST /api/v1/persons/duplicate-check`, because the failure envelope keeps no match list and a global error mapping change is out of scope.
- PR 2 of 2 built (T5 to T7), in review (PR #220): merge, log safety, MINOR fixes of the round 2 verdict (Leo's CONTINUE). The merge route is PERM-114 (Admin only, L1 A); a refusal answers VALIDATION with a fixed message (no new error mapping).
- Tests: see the PR body.

