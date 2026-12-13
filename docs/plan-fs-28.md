# Plan: fs-28

Issue #158. Task ID for commits: `FS-28` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-28, with rows 7-001..7-004 in part), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK at approval time (CLAUDE.md: schema, permission, security). If Leo does not accept a recommended option, Code builds the alternative he names and nothing else.

## Goal

- Problem: there is no master data API. Brands (ENT-010) have no table and no endpoint, and FS-29 (regions, locations, positions, stations, programs) needs one proven pattern to repeat.
- Users: M, Sr and A write; all signed-in roles read (API-CONTRACT §8.4). Leo as owner.
- Value: one reference implementation (migration, shared rules, repository, service, controller, tests, pattern doc) built on the FS-09 base repository, the FS-11 reference-check port style, the FS-18 `@Perm` guard and the shared validation kernel.
- Scope (the six request items): (1) brands API under `/api/v1/brands`: create, list (cursor paging), get by id, update, deactivate, reactivate, and delete only when unreferenced; (2) a PERM id on every endpoint through `@Perm`, listed in the PERM registry test, scope through the FS-18 scope engine; (3) validation kernel, `row_version` conflict (409 `CONFLICT` with `current`), audit row in the same transaction; (4) unit, integration, per-role permission and validation tests, `npm run test:db`; (5) `docs/patterns/master-data-api.md`; (6) PROJECT-STATE, CHANGELOG and this plan's Status.
- Out of scope (as the request): other master data entities (FS-29), any web screen (FS-30), delegations, user administration, Render and Neon settings, any deploy.
- Success: every request item has a named passing test; every acceptance command exits 0; CI green on the exact head.
- Risks: a migration (`0009`) and permission-guarded routes; a wrong PERM choice (see L2); a hard delete losing data before the Recycle bin exists (see L3). Mitigation: the audit row holds the old record in the delete transaction.
- Effort: M, one PR (six tasks, no stacked PRs).

### Points that need Leo's separate OK (Leo decides)

- **L1. Migration `0009_brands`.** ENT-010 defines brands (code permanent, name, colour; MUT; id `BRD-nnnn`, prefix already in the `id_counters` CHECK of `0005`), so this is the table DATA-MODEL already defines, but it is a migration (Risk: high). Recommended columns: `id`, `code`, `name`, `colour`, `status` (active, inactive), `row_version`, `created_at`, `created_by`, `updated_at`, `updated_by`. `status`, `row_version` and the audit columns are the standard MUT columns, not new business fields. `code` is unique (case-insensitive) and a trigger refuses a change of `code` (permanent). No other column. The `down` file drops the table and the trigger; the `id_counters` row stays.
- **L2. Which PERM ids.** API-CONTRACT §8.4 says: write is PERM-061 (M, Sr, A); read is "view all". PERMISSIONS PERM-110 says "create/edit users, roles, brands" is Admin only, which conflicts. Recommended: writes (create, update, deactivate, reactivate) use PERM-061 as API-CONTRACT says; PERM-110 stays for users and roles. For reads, the FS-18 matrix denies PERM-061 to O and S (their `V` cell is mapped to deny), so a PERM-061 read would hide brands from O and S. Recommended: the two GET endpoints use `@SessionOnly()` (any signed-in role, no PERM id, no new cell). This widens `@SessionOnly` beyond the FS-18 L3 list (sign-out, me, change-password), so it needs your OK. Alternative: add a read PERM id (a new permission cell: not planned without your OK).
- **L3. Delete.** DATA-MODEL says "D; B if unreferenced" and D021 says deletes are Admin only, with reason, to the Recycle bin; the Recycle bin is FS-24 and does not exist. Recommended: `DELETE /api/v1/brands/:id` with PERM-114 (Admin; reason required), allowed only when the reference check says the brand is unreferenced (else 409 `BLOCKED_BY_RULE`), and the audit row holds the full old record in the same transaction so FS-24 can restore it. A hard delete before the Recycle bin is the risk. Alternative: no delete endpoint in FS-28 (deactivate only) and the pattern doc records delete as FS-24.
- **L4. Reference check.** No table references brands yet (user_brands, locations, batches do not exist). Recommended: an abstract `BrandReferenceCheck` port with a temporary `NotReferencedCheck` adapter, exactly as FS-11 did for lookups; each later module registers its own check in the PR that adds the reference.
- **L5. Field rules** (DATA-MODEL gives no format): `code` 2 to 10 characters, capital letters and digits only; `name` 1 to 80 characters, unique among active brands; `colour` `#RRGGBB` or empty. Deactivate takes an optional `reason`. These are validation rules, not scoring.

## Architecture (short)

Request -> global CsrfGuard and AuthzGuard (FS-14, FS-18) -> `BrandsController` (`apps/api/src/master-data/brands/`; `@Perm`, validation, envelope) -> `BrandsService` (transaction through the unit of work; audit writer; reference check port; `IdService` for `BRD-`) -> `BrandsRepository` (extends `BaseRepository`: cursor list, `findInScope`, `updateVersioned`) -> PostgreSQL. Pure rules (field schema, code format, status transitions) live in `packages/shared/src/master-data.ts` and do no I/O. A stale `row_version` raises `CONFLICT` with `current` (API-007). Audit events: `MASTER.BRAND.CREATED`, `.UPDATED`, `.DEACTIVATED`, `.REACTIVATED`, `.DELETED` (old and new values), written in the same transaction as the change.

## Tasks

All tasks: agent Code, in this order, one commit each, on branch `claude/fs-28`.

1. **T1 Migration 0009 (item 3, L1).** `db/migrations/0009_brands.up.sql` and `.down.sql`; notes in `db/migrations/README.md`; ENT-010 schema note in `docs/DATA-MODEL.md`; the test-list updates (`tools/migrate.int.test.mjs`, schema-lint specs in `apps/api/src/database/`). Check: migrate up and down on a clean database; a change of `code` is refused; schema lint passes.
2. **T2 Shared rules (item 3).** `packages/shared/src/master-data.ts` and `master-data.test.ts`: brand field schema for the validation kernel, code and colour formats, status transitions. Check: unit tests and the ESLint rules for `packages/shared`.
3. **T3 Repository (items 1, 4).** `apps/api/src/master-data/brands/brands.repository.ts` and `brands.repository.int.spec.ts`. Check: `npm run test:db` (cursor paging, unique code, versioned update, delete).
4. **T4 Service and reference port (items 1, 3).** `brands.service.ts`, `brand-reference-check.port.ts` and specs: create, update with `row_version`, deactivate, reactivate, delete rules, audit in one transaction (rolled back together on failure). Check: unit and integration tests.
5. **T5 Controller, module, PERM and role tests (items 1, 2, 4).** `brands.controller.ts`, `master-data.module.ts`, wiring in `apps/api/src/app.module.ts`; HTTP integration tests per endpoint and per role from the seed (allow and deny for O, S, M, Sr, A and no session), validation errors, 409 conflict; the PERM registry test covers the new routes. Check: `perm-registry.spec.ts` and the new int specs pass.
6. **T6 Pattern doc and status (items 5, 6).** `docs/patterns/master-data-api.md` (file layout, controller, service, repository and test shape, the checklist FS-29 repeats per entity); `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this plan's Status section. Check: the docs checks inside `npm test` pass.

Model plan: build sonnet; review opus (risk high, migration and permissions); fix sonnet, opus on a second attempt

Request items to tasks (D083, N = 6): item 1 -> T3, T4, T5; item 2 -> T5; item 3 -> T1, T2, T4; item 4 -> T3, T4, T5; item 5 -> T6; item 6 -> T6.

## Tests

- Tooling: Jest (`apps/api` unit and `*.int.spec.ts`), the `packages/shared` runner, PostgreSQL 16 from `TEST_DATABASE_URL`, the in-repo migration runner.
- Unit: shared rules (formats, transitions); service logic with a fake repository (conflict, reference block, audit call).
- Integration (`npm run test:db`): migration up and down; repository; service transaction (audit and change commit or roll back together); HTTP tests per endpoint and per role from the FS-18 seed (allow and deny); validation tests (bad code, bad colour, duplicate code, missing `row_version`); the PERM registry test.
- "Tests pass" means: `npm ci`, lint, typecheck, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm test` and `npm run test:db` exit 0 locally and in CI on the exact head; no test skipped; no file mode 100755.
- Cannot run in a cloud session without Postgres: `npm run test:db`; with no database Code reports it UNVERIFIED and CI is the evidence.

## Merge plan

- Branch: `claude/fs-28`, from updated `main`; one PR.
- Merge method: merge commit (not squash); delete the branch after the merge.
- Merge conditions: the Lead's Opus `VERDICT: APPROVED` on the exact head with `Request check: 6 of 6 items done`; Code's result with `Plan check: 6 of 6 request items covered`; CI green on the exact head; owner proxy audit `PASS`; Leo taps Merge himself (D084).
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/api/src/master-data/, apps/api/src/app.module.ts, apps/api/src/authz/, apps/api/src/database/, apps/api/src/test-support/, apps/api/prisma/, packages/shared/src/, db/migrations/, tools/migrate.int.test.mjs, docs/patterns/, docs/DATA-MODEL.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-28.md, apps/api/src/observability/all-exceptions.filter.ts (one line, approved 2026-12-13)

Commits: `FS-28 T1: ...` to `FS-28 T6: ...`; the plan commit is `FS-28 Plan: fs-28 (awaiting approval)`.

## Readiness

| Item | Status | Evidence / note |
| --- | --- | --- |
| Repository, labels, CI, merge commits | READY | readiness script: all present |
| FS-18 (guard, `@Perm`, scope, seed) | READY | merged, PR #157 |
| FS-09 base repository, FS-11 port style, validation kernel | READY | files present in `apps/api/src/database/`, `lookups/`, `packages/shared/src/validate.ts` |
| `BRD` id prefix | READY | `packages/shared/src/ids.ts`, `0005` CHECK |
| `brands` table | NEEDS SETUP | none in migrations; T1 creates it after L1 |
| PostgreSQL for `test:db` | UNVERIFIED | CI service; local only if `TEST_DATABASE_URL` is set |
| Branch protection, rulesets | NOT REQUIRED | private free plan; the merge gate is `loop_gh.py merge` |
| Deploy, hosting, secrets, external APIs, new dependency | NOT REQUIRED | no deploy; no new dependency |

Checklist for Leo: reply `APPROVED` and state any L1 to L5 option you change (default: the recommended ones); at the end, tap Merge yourself after the Opus verdict and the proxy audit `PASS`.

APPROVED by lheiiyy on 2026-12-12 (L1 to L5 as in the approval comment; L3 alternative: no DELETE endpoint, deactivate only, delete deferred to FS-24)

## Status

Built T1 to T6 on `claude/fs-28`, PR #159. Decisions: L1 migration 0009_brands; L2 writes PERM-061, the two GETs `@SessionOnly`; L3 no DELETE endpoint; L4 temporary `BrandReferenceCheck` port; L5 field rules as recommended.

Approved widening of the Files in scope (Leo, 2026-12-13, CONTINUE on issue #158): one line `NOT_FOUND: 404` in `ENVELOPE_STATUS` of `apps/api/src/observability/all-exceptions.filter.ts`, with one HTTP test (unknown brand id gives 404 NOT_FOUND in the envelope). Only that code was added; `NOT_IN_SCOPE` is a follow-up.

Tests: `npm run test:db` (local Postgres 16): 34 suites, 642 tests passed. `npm test`: passed.
