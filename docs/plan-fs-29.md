# Plan: fs-29

Issue #160. Task ID for commits: `FS-29` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-29, with rows 7-001..7-004 in part), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK at approval time (CLAUDE.md: schema, permission, security, global error mapping). If Leo does not accept a recommended option, Code builds the alternative he names and nothing else. The slice is split into two PRs (no stacked PRs): PR 1 is this branch `claude/fs-29`; PR 2 is branched from updated `main` after Leo merges PR 1.

## Goal

- Problem: only brands (FS-28) have a master data API. Regions, locations, positions, stations and programs have no table and no endpoint, and FS-30 (master data screens) and FS-31 (import) need them. WF-011 (store deactivation) has no rules in code.
- Users: M, Sr and A write; every signed-in role reads (API-CONTRACT section 8.4). Leo as owner.
- Value: five more entities on the one FS-28 pattern, held to the same behaviour by one shared conformance test.
- Scope (the seven request items): (1) one API module per entity: create, list with cursor paging, get by id, update with `row_version`, deactivate, reactivate, no DELETE; (2) migrations only for the tables DATA-MODEL defines and only with the columns it defines, standard MUT columns as in `0009_brands`; (3) a PERM id (`@Perm`) on every write route and `@SessionOnly` on reads, as FS-28; no new PERM id or cell; the PERM registry test lists only the new routes; (4) the WF-011 skeleton: states and transitions as pure rules in `packages/shared` and a status record, no screen; (5) one conformance test over brands and the five entities; (6) the FS-28 follow-ups: name trimmed, active-name uniqueness case-insensitive, no second UPDATE for `updated_at`, and the `NOT_IN_SCOPE` mapping as a Leo-decides point; (7) docs.
- Out of scope: master data screens (FS-30), delete and the Recycle bin (FS-24), users administration, bulk import, any real data, Render and Neon settings, the reassignment queue that WF-011 feeds (ENT-115, WF-013), brand scope tables, `user_locations` scope filtering.
- Success: every request item has a named passing test; every acceptance command exits 0; CI green on the exact head of each PR.
- Risks: six migrations and permission-guarded routes (Risk: high); columns that DATA-MODEL names but does not type (see S1 to S3). Mitigation: the schema is listed here for Leo's OK before any build, and nothing outside DATA-MODEL is added.
- Effort: L, two PRs, 11 tasks.

## Points that need Leo's separate OK (Leo decides)

The recommended option is the default if Leo only writes `APPROVED`.

- **S1. Migrations (schema OK).** Each has an `up` and a `down` file in `db/migrations/`. All new tables carry the standard MUT columns exactly as `0009_brands`: `id` (`<PREFIX>-nnnn`), `status` (`active`, `inactive`), `row_version`, `created_at`, `created_by`, `updated_at`, `updated_by` (keys to `users`); no `legacy_ref`, no `is_active`. The `id_counters` CHECK already lists `REG`, `LOC`, `POS`, `STN` and `PRG` (`0005`), so it is not changed. Each `down` drops its table, trigger and index.
  - `0010_brands_name_ci` (PR 1): replaces `brands_name_active_unique` with a unique index on `lower(name)` where `status = 'active'` (item 6). `down` restores the old index. No column change.
  - `0011_regions` (PR 1), ENT-011: `name` (1 to 80 characters, not blank), unique case-insensitively among active rows. No code column: DATA-MODEL gives regions only a name.
  - `0012_positions` (PR 1), ENT-013: `name` (as regions), `level` (`staff` or `manager`), `requires_ho_techval` (boolean, not null, no default; the create request must send it).
  - `0013_stations` (PR 1), ENT-014: `name` (as regions), `certification_required` (boolean, not null, no default), `validity_months` (integer 1 to 120, null; required when `certification_required` is true, null otherwise).
  - `0014_programs` (PR 1), ENT-019: `name` (as regions), `training_type` (text, a `value` of the lookup category `training_type`, checked by the service against an active lookup, no foreign key because lookups key on `id`), `duration_days` (integer 1 to 3650, not null), `has_post_test` (boolean, not null, no default).
  - `0015_locations` (PR 2), ENT-012: `location_type` (text, a `value` of the lookup category `location_type`, checked by the service), `name` (as regions), `brand_id` (not null, key to `brands`), `region_id` (null, key to `regions`; a region is a filter only, D005), `date_opened` (date, null), `date_closed` (date, null, never before `date_opened`), `visit_frequency` (text, null, a `value` of the lookup category `visit_frequency`, checked by the service), `ownership_type` (text, null, 1 to 40 characters), `address` (text, null, up to 200 characters). Name unique case-insensitively among active locations of the same brand.
- **S2. Columns DATA-MODEL does not type.** The recommended choices above: duration unit is days (D050 and D055 count block length in days); the `validity_months` rule; `ownership_type` is free text because no value list exists, so none is invented; `address` is built because the field list names it (marked with a dagger). Alternative: Leo names a unit or drops a column.
- **S3. Brand scope of positions and stations.** DATA-MODEL says "brand scope" but defines no column or table. Recommended: not built in FS-29 and recorded as a follow-up; Leo defines the table (for example `position_brands`) in a later slice. Alternative: Leo names the structure and Code adds it, which is a schema change to this plan.
- **S4. Location status.** DATA-MODEL says "active / closed (+ system active flag)". Recommended: `status` active or inactive as on brands, and the closing date in `date_closed`; WF-011 names the transition Active to Deactivated. Alternative: add a third value `closed`.
- **S5. Which PERM ids.** Recommended: writes (create, update, deactivate, reactivate) of all five entities use PERM-061 (M, Sr, A), as API-CONTRACT 8.4 says; reads are `@SessionOnly` as in FS-28 (Leo's decision of 2026-12-12, L2). `locations.deactivate` uses PERM-061, not PERM-115: PERM-115 is a request by Admin only and the WF-011 approval path is not stated (TBD). No new PERM id or cell. Audit action ids follow API-CONTRACT: `MASTER.REGION.*`, `MASTER.POSITION.*`, `MASTER.STATION.*`, `PROGRAM.*`, `LOCATION.*` (CREATED, UPDATED, DEACTIVATED, REACTIVATED).
- **S6. Location reads and scope.** API-CONTRACT 8.4 says locations read "all (scope for SH/AM)". `user_locations` (ENT-028) does not exist yet. Recommended: every signed-in role reads every location now; scope filtering for Store Head and Area Manager arrives with `user_locations`. Alternative: Leo accepts nothing less and the locations part waits for ENT-028 (BLOCKED).
- **S7. WF-011 skeleton content.** Recommended: pure rules for one transition Active to Deactivated (reactivation is the FS-28 action back to Active); `reason` required; `effective_date` (default today) recorded in a `status_history` row (entity `location`) in the same transaction; audit `LOCATION.DEACTIVATED`. Not built: the supervisor queue, notifications, the approval path, and the effects on plans, tasks and cases (they need ENT-080, ENT-072, ENT-090 and ENT-115, which do not exist). Each is a follow-up named in PROJECT-STATE.
- **S8. `NOT_IN_SCOPE` mapping.** `apps/api/src/observability/all-exceptions.filter.ts` does not map `NOT_IN_SCOPE`, so a scope refusal could surface as 500. This is a global error mapping. Recommended: map `NOT_IN_SCOPE` to 403 (one line and one HTTP test), as Leo approved for `NOT_FOUND` on 2026-12-13. Alternative: leave it unmapped and keep it a follow-up; then Code does not touch that file.
- **S9. Brands follow-ups (item 6).** Recommended: the name is trimmed (leading and trailing spaces) before validation and storage for brands and the five entities, through one pure function in `packages/shared`; the active-name uniqueness rule is case-insensitive (migration `0010` for brands, built in for the new tables); the brands repository drops its second UPDATE for `updated_at`. This changes the behaviour of an existing, merged endpoint (a name that differs only by case is now a duplicate).

## Architecture (short)

Request -> global CsrfGuard and AuthzGuard -> one controller per entity (`apps/api/src/master-data/<entity>/`; `@Perm` on writes, `@SessionOnly` on reads, validation, envelope) -> one service per entity (unit of work, audit writer, reference-check port, `IdService`) -> one repository per entity (extends `BaseRepository`) -> PostgreSQL. Field schemas, formats and status transitions are pure and live in `packages/shared/src/master-data.ts` (and `wf-011.ts` for the WF-011 rules). Shared helpers inside `apps/api/src/master-data/` (for example the list and transition plumbing) are allowed to avoid five copies; the per-entity files stay as in `docs/patterns/master-data-api.md`. A stale `row_version` raises `CONFLICT` 409 with `current`. Each reference check uses the FS-28 port style with a temporary `NotReferencedCheck`. Locations read the lookup service for `location_type` and `visit_frequency`, and programs for `training_type`; an unknown or inactive lookup value is `VALIDATION` on that field.

## Tasks

All tasks: agent Code, in this order, one commit each (`FS-29 T<n>: ...`).

PR 1, branch `claude/fs-29` (this plan file is its first commit):

1. **T1 Shared rules and brands follow-ups (item 6).** `packages/shared/src/master-data.ts` and `master-data.test.ts`: generic name rule (trim, 1 to 80), region, position, station and program schemas and transitions; brands use the trimmed name. `db/migrations/0010_brands_name_ci.*`, the brands repository (single UPDATE), brands service and tests; the S8 line only if approved. Check: shared tests, brands specs, migrate up and down, schema lint.
2. **T2 Regions (items 1, 2, 3).** `0011_regions.*`, `regions/` repository, service, port, controller, specs, module wiring. Check: HTTP, service and repository tests; the PERM registry lists the new routes.
3. **T3 Positions (items 1, 2, 3).** `0012_positions.*`, `positions/` files and specs. Check: as T2.
4. **T4 Stations (items 1, 2, 3).** `0013_stations.*`, `stations/` files and specs. Check: as T2, plus the `validity_months` rule.
5. **T5 Programs (items 1, 2, 3).** `0014_programs.*`, `programs/` files and specs, lookup check for `training_type`. Check: as T2.
6. **T6 Conformance test (item 5).** `apps/api/src/master-data/master-data.conformance.int.spec.ts`: one table of entity descriptors (brands, regions, positions, stations, programs; locations added in PR 2) run through the same checks: validation, unknown field, allow and deny per role from the seed, audit row in the same transaction (rolled back with the change), `row_version` 409, unknown id 404, deactivate and reactivate, no DELETE route. Check: the suite passes and fails when a descriptor is wrong.
7. **T7 PR 1 docs (item 7).** `docs/DATA-MODEL.md` schema notes, `db/migrations/README.md`, `docs/patterns/master-data-api.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, this plan's Status. Check: the docs checks inside `npm test`.

PR 2, branch `claude/fs-29-locations`, from updated `main` after Leo merges PR 1:

8. **T8 WF-011 rules (item 4).** `packages/shared/src/wf-011.ts` and test: states Active and Deactivated, the transition, required fields, the status record shape. Check: shared tests.
9. **T9 Locations (items 1, 2, 3, 4).** `0015_locations.*`, `locations/` repository, service (WF-011 rules, `status_history` row, `LOCATION.*` audit, lookup checks), controller, specs, wiring. Check: HTTP, service and repository tests; the PERM registry.
10. **T10 Conformance for locations (item 5).** Add the locations descriptor to the T6 test. Check: the suite passes.
11. **T11 PR 2 docs (item 7).** DATA-MODEL ENT-012 note, WORKFLOWS WF-011 status note, pattern doc (what the conformance test adds), PROJECT-STATE, CHANGELOG, plan Status. Check: the docs checks.

Model plan: build sonnet; review opus (risk high, migrations and permissions); fix sonnet, opus on a second attempt

Request items to tasks (D083, N = 7): item 1 -> T2, T3, T4, T5, T9; item 2 -> T1 to T5, T9; item 3 -> T2 to T5, T9; item 4 -> T8, T9; item 5 -> T6, T10; item 6 -> T1; item 7 -> T7, T11.

## Tests

- Tooling: Jest (`apps/api` unit and `*.int.spec.ts`), the `packages/shared` runner, PostgreSQL 16 from `TEST_DATABASE_URL`, the in-repo migration runner.
- Unit: shared rules (name trim, formats, the `validity_months` rule, WF-011 transitions); services with fakes (conflict, lookup check, audit call).
- Integration (`npm run test:db`): migrations up and down; repositories (paging, unique name ignoring case, versioned update); service transactions (audit, history and change roll back together); HTTP per entity and per role from the seed (O, S, M, Sr, A, no session), CSRF, validation, duplicate, stale `row_version`, unknown id 404, no delete route; the PERM registry test; the conformance test.
- "Tests pass" means: `npm ci`, lint, typecheck, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm test` and `npm run test:db` exit 0 locally and in CI on the exact head of each PR; no test skipped; no file mode 100755.
- Cannot run without Postgres: `npm run test:db`; with no database Code reports it UNVERIFIED and CI is the evidence.

## Merge plan

- Branches: `claude/fs-29` (PR 1) and `claude/fs-29-locations` (PR 2), each from updated `main`; no stacked PRs; stop after PR 1 until Leo merges it.
- Merge method: merge commit (not squash); delete the branch after the merge.
- Merge conditions, per PR: the Lead's Opus `VERDICT: APPROVED` on the exact head with the `Request check: N of N items done` line (items that belong to PR 2 are listed as such in PR 1); Code's result with `Plan check: 7 of 7 request items covered`; CI green on the exact head; owner proxy audit `PASS`; Leo taps Merge himself (D084).
- Release policy: no deploy.
- Commits: `FS-29 Plan: fs-29 (awaiting approval)`, then `FS-29 T1: ...` to `FS-29 T11: ...`.

Risk: high
CI required: yes
Files in scope: apps/api/src/master-data/, apps/api/src/app.module.ts, apps/api/src/authz/, apps/api/src/database/, apps/api/src/test-support/, apps/api/prisma/, apps/api/src/observability/all-exceptions.filter.ts, packages/shared/src/, db/migrations/, tools/migrate.int.test.mjs, docs/patterns/, docs/DATA-MODEL.md, docs/WORKFLOWS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-29.md

## Readiness

| Item | Status | Evidence / note |
| --- | --- | --- |
| Repository, labels, CI, merge commits | READY | readiness script, see the issue reply |
| FS-28 pattern, `@Perm`, `@SessionOnly`, base repository, validation kernel | READY | merged, PR #159; `docs/patterns/master-data-api.md` |
| `REG`, `LOC`, `POS`, `STN`, `PRG` id prefixes | READY | `0005` CHECK lists them |
| Tables regions, locations, positions, stations, programs | NEEDS SETUP | none in migrations; T2 to T5 and T9 create them after S1 |
| Lookup values (`location_type`, `visit_frequency`, `training_type`) | NEEDS SETUP | no seed in migrations; tests insert their own; Admin adds values before real use (FS-33 gate); no seed is built here |
| `user_locations` (ENT-028) for location scope | NOT REQUIRED | S6: scope filtering is a follow-up |
| PostgreSQL for `test:db` | UNVERIFIED | CI service; local only if `TEST_DATABASE_URL` is set |
| Deploy, hosting, external APIs, new dependency | NOT REQUIRED | no deploy; no new dependency |

Checklist for Leo: reply `APPROVED` and state any S1 to S9 option you change (default: the recommended ones); after PR 1 is reviewed, tap Merge yourself (Opus verdict and proxy audit `PASS` first), then the loop starts PR 2.

APPROVED by lheiiyy on 2026-12-13

## Status

PR 1 built on `claude/fs-29` (T1 to T7), with the recommended options S1 to S9:

- T1: shared rules (`trimName`, generic list query and transition, region, position, station and program schemas) in `packages/shared/src/master-data.ts`; migration `0010_brands_name_ci`; the brands repository makes one UPDATE (`BaseRepository.updateVersioned` gained the option `stampUpdatedAt`); `NOT_IN_SCOPE` maps to 403 in `ENVELOPE_STATUS` (S8) with one HTTP test (`apps/api/src/authz/not-in-scope-envelope.spec.ts`).
- T2 to T5: regions, positions, stations and programs (migrations `0011` to `0014`), each with a repository, service, reference-check port and controller on the shared `master-record.repository.ts`, `master-record.service.ts` and `master-record.controller.ts`; reads `@SessionOnly`, writes PERM-061; the PERM registry test lists the new routes. ENT-019 keeps its DATA-MODEL table name `training_programs`; the API path is `/api/v1/programs`.
- T6: `apps/api/src/master-data/master-data.conformance.int.spec.ts` over brands, regions, positions, stations and programs.
- T7: DATA-MODEL notes, `db/migrations/README.md`, the pattern doc, PROJECT-STATE, CHANGELOG and this Status.

PR 1 was merged by Leo (PR #161, merge `95b2dc5`). PR 2 built on `claude/fs-29-locations` from updated `main` (T8 to T11), with the options S1 to S9 as approved:

- T8: `packages/shared/src/wf-011.ts` and test: states Active and Deactivated, the one transition, the deactivation body (reason required, effective date default today), the status record.
- T9: migration `0015_locations` (ENT-012); location rules in `master-data.ts`; `LocationsRepository` (name group `brand_id`, date columns), `LocationsService` (lookup, brand and region checks, `status_history` row, `LOCATION.*` audit), `LocationsController` (reads `@SessionOnly`, writes PERM-061; S5 and S6), reference checks that replace the temporary brand and region ones; the shared helpers gained `nameGroup`, `dateFields`, `checkTransitionBody` and `afterStatusChange`; the PERM registry and schema-lint lists include the new routes and table.
- T10: the `locations` descriptor in the conformance test (six entities); its deactivate calls always send a reason.
- T11: DATA-MODEL ENT-012 note, WORKFLOWS WF-011 note, `db/migrations/README.md`, the pattern doc, PROJECT-STATE, CHANGELOG and this Status.

Tests: lint, typecheck, `lint:layers`, `check:deps`, build exit 0; `npm test` exit 0 (API 275, shared 173, web 213); `npm run test:db` exit 0 (API 759 passed, migrate 8 passed). No new dependency or PERM id.

Follow-ups: brand scope of positions and stations (S3, Leo defines the table); `training_type` lookup values before real use (FS-33 gate).
