# Plan: fs-40-permseed

SLICE PLAN: `FS-40-PERMSEED`, load the permission matrix on staging (and a defined path for production). Issue #249.
SLICE: fix, size M, one PR. Depends on FS-18 (`role_permissions`, seed), FS-22 (matrix editor), FS-40-FILESTORE (merged). Blocked by: nothing. Cited: `CLAUDE.md`, `docs/PROJECT-STATE.md`, `docs/PLAN.md` §15, `docs/PERMISSIONS.md` Appendix A, `docs/DECISIONS.md` D094 and D098 to D102, `docs/STAGING.md`, `docs/FS-40-CHECKLIST.md`, `db/migrations/0008_role_permissions.*`, `apps/api/src/authz/permission-matrix.seed.ts`, `apps/api/src/database/seed/seed-runner.ts`, `packages/shared/src/permission-matrix.ts`.

Plan check: 9 of 9 request items covered

| Request item | Task |
| --- | --- |
| 1. Compare (a) SQL migration, (b) owner-run script, (c) guarded startup step, and recommend one with reasons | Section 2 (comparison), T1 |
| 2. Rows equal the existing `permissionMatrix` data; `permission-matrix.doc.spec.ts` still proves it | T2, T3 |
| 3. Idempotent: a second run changes nothing and never overwrites a later Admin edit | T1, T3 |
| 4. No new PERM id, no change of who may do what, no matrix content change | T1, T3 (equality test) |
| 5. A defined, safe path for production; B1 and D102 not lifted | Section 2, T1, T4 |
| 6. Audit row for the change where the framework allows it | T1 |
| 7. Reversible: a `down`, or backed up first | T1 |
| 8. Status docs in the same PR: PROJECT-STATE, CHANGELOG, PLAN §15, STAGING (Leo's steps after the deploy, no computer needed) | T4 |
| 9. Acceptance: `npm ci`, lint, typecheck, `npm test`, `test:db` exit 0; no mode 100755; CI `test` and `e2e` green; no secret; commits start with `FS-40-PERMSEED`; staging Admin `auth/me` shows PERM-110, 112, 113, 114, 118 (UNVERIFIED in the cloud, Leo's check after the staging deploy) | Tests, T4 |

## 1. Business plan (Goal)

- **Problem:** on staging `role_permissions` is empty (only tests run `permissionMatrixSeed`). The Admin has `capabilities: []`, sees no Admin screen and cannot open the matrix editor, which itself needs a capability. The R2 backup trial is blocked.
- **Users:** Leo, on a tablet or phone, with no computer most of the time.
- **Value:** the matrix of PERMISSIONS Appendix A reaches the staging database by the normal deploy, with no developer shell.
- **Scope:** load the existing matrix rows; nothing else.
- **Out of scope:** any matrix content change, FS-40-B1 (`PRODUCTION_REFUSED`, `R2_ENVS`), secrets, accounts, real personal data, deploy.
- **Success metrics:** after the staging deploy, the staging Admin's `GET /api/v1/auth/me` lists PERM-110, 112, 113, 114 and 118 (Leo's check, UNVERIFIED here).
- **Risks:** permissions and schema, so Risk: high. Wrong rows would widen access. Mitigation: rows generated from the shared matrix data and compared to it by a test; fail-closed lookup unchanged.
- **Effort estimate:** M, 4 tasks, one PR.

## 2. Architecture and the three options

Facts: `role_permissions` is insert-only (trigger) and one row per role, PERM id and `effective_from`. The seed uses the fixed instant `MATRIX_SEED_EFFECTIVE_FROM` (2026-12-12). An Admin edit through the matrix editor is a new row with a later `effective_from` that supersedes the old one, and the guard reads the latest row. So a seed row at the fixed older instant can never override an edit. The API container already runs `node tools/migrate.mjs up` before it starts on every deploy.

| Option | Reaches staging without a shell | Production | Idempotent and keeps edits | Verdict |
| --- | --- | --- | --- | --- |
| (a) Plain SQL migration | Yes, at the next deploy | Same file, runs at the first production migrate; no SeedRunner refusal involved | Yes: skip a row that already exists for the role, PERM id and instant; Admin edits sit at later instants | **Recommended** |
| (b) Owner-run script | No, needs Leo's computer | Same problem, plus a hand step in production | Yes | Rejected: breaks the "no shell" need |
| (c) Guarded startup step | Yes | Needs a second path around SeedRunner, which refuses production by design; a new boot-time write path | Yes | Rejected: widens the SeedRunner rules and adds a permanent startup write |

Recommendation (a), with these points:
- **Migration `0026_permission_matrix_seed`** (the next free number; Code checks `db/migrations` first) inserts one row per PERM id and each of the five matrix roles O, S, M, Sr, A, with the scope and decision of Appendix A (D094 included), at `effective_from = 2026-12-12T00:00:00Z`, the same instant as the test seed. It is idempotent: it inserts only where no row exists for that role, PERM id and instant (`on conflict (role_code, permission_code, effective_from) do nothing`), so a second run changes nothing and a later Admin edit is never touched. IDs `RPM-nnnnnn` are taken from `id_counters` (prefix RPM, year 0) in the same migration, so the application allocator continues after them.
- **Content cannot drift:** the SQL is generated from the `permissionMatrix` data in `packages/shared` by a small tool script, and a test parses the migration and compares every row with the shared data. `permission-matrix.doc.spec.ts` (data against the document) is unchanged and still runs, so document, data and migration are tied.
- **Audit row:** the migration writes one `audit_log` row (action `PERMISSION_MATRIX.SEEDED`, system actor, in the same transaction) if the audit table and the audit-exception check (`tools/audit-exceptions`) allow a migration to write it. If the framework refuses it, Code stops with BLOCKED and parks `needs-leo`; it does not weaken the audit guard.
- **Production path:** the same migration file is the production path. Production still refuses `APP_ENV=production` at startup (B1, D102 not lifted), so nothing runs there yet; when B1 is lifted, the first production migrate loads the same rows and the Admin can sign in with capabilities. `SEEDABLE_ENVS` is not changed. Leo should confirm this one point (question 1).
- **Reversible:** the `down` deletes only the rows of the seed instant that have no superseding row. Because the table is insert-only, the `down` disables the guard triggers inside its own transaction, as the migration tests' pattern allows, or the plan falls back to "backed up first"; Code states which one in the PR. Local development and tests only, like earlier `down` files.
- **Layers:** SQL and a tool script only; no service, controller, PERM id, RULE id, route or dependency changes.

## 3. Task breakdown (Tasks)

All tasks: agent Code, in this order, one commit each, tests first where possible.

1. **T1 Migration.** Files: `db/migrations/0026_permission_matrix_seed.up.sql`, `.down.sql`, `tools/gen-permission-seed.mjs` (generator; reads the built `@tdms/shared`), `db/migrations/README.md` (one note). Check: applies on an empty `role_permissions`, a second `up` inserts nothing, the audit row is written once.
2. **T2 Equality test.** Files: `apps/api/src/authz/permission-seed-migration.int.spec.ts` (new). Check: after `migrate up`, every (role, PERM id) cell equals `matrix.matrixCell`; the row count is `PERM_IDS x MATRIX_ROLES`; no row for Store Head or Area Manager.
3. **T3 Idempotence and edit safety test.** Files: same new spec, plus a check that `permission-seed.int.spec.ts`, `permission-matrix.int.spec.ts` and `matrix-admin.int.spec.ts` still pass with the migration's rows present (they currently start from an empty table; adjust only their setup if needed). Check: a matrix-editor edit made after the migration stays in force after a re-run; `permission-matrix.doc.spec.ts` passes unchanged.
4. **T4 Docs and final run.** Files: `docs/PROJECT-STATE.md` (Slice status row, paragraph, "Recently merged", "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` §15, `docs/STAGING.md` (after the staging deploy Leo only signs in as Admin on his tablet and opens the Users or Backups screen; nothing needs a computer), `docs/plan-fs-40-permseed.md` (Status). Check: `npm ci`, lint, typecheck, `npm test`, `npm run test:db` exit 0; no mode 100755; no secret.

Model plan: build opus (permissions and migration); review opus (risk high, hard stop on `db/migrations/`); fix sonnet, opus on a second attempt

## 4. Test plan (Tests)

- **What and tooling:** Vitest integration tests with the Postgres service (`npm run test:db`), the migration runner test, `permission-matrix.doc.spec.ts`, the existing matrix and guard specs.
- **"Tests pass" means:** `npm ci`, lint, typecheck, `npm test` and `npm run test:db` exit 0 on the exact head; CI `test` and `e2e` green; no file mode 100755 added; a search of the diff finds no secret or real value; every commit starts with `FS-40-PERMSEED`.
- **Cannot run in a cloud session:** the real staging database and Leo's `auth/me` check (UNVERIFIED until the staging deploy). The database tests need `TEST_DATABASE_URL`; if the session has no Postgres, the result says so and CI carries it.

## 5. Merge plan

- Branch: `claude/fs-40-permseed`, from updated `main`; one PR. Merge method: merge commit, not squash.
- Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, and the independent Opus audit (`PASS`) before Leo's own Merge tap. Risk is high, so Code does not merge: Leo taps Merge.
- Commits: for example `FS-40-PERMSEED T1: permission matrix seed migration`.
- Needs a separate OK: schema change (a data-only migration, no new table or column), permission and security impact; this plan asks for that OK, and the Admin audit rule stays as in D094. Soft STOP (park `needs-leo`): a new PERM or RULE id, a matrix content change, a new dependency, a change of the global error mapping, lifting `PRODUCTION_REFUSED` or `R2_ENVS`.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-40-permseed.md, db/migrations/, db/migrations/README.md, tools/gen-permission-seed.mjs, apps/api/src/authz/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/STAGING.md

## 6. Readiness

| Item | Status |
| --- | --- |
| `role_permissions`, matrix data, seed (FS-18), editor (FS-22) | READY |
| Migrations run at API start on staging (`docs/STAGING.md`) | READY |
| Postgres for `test:db` in this cloud session | UNVERIFIED (CI has the service) |
| Audit row written from a migration | UNVERIFIED (Code checks; BLOCKED if refused) |
| New dependency, new PERM or RULE id, matrix change, B1 | NOT REQUIRED |
| Staging result (`auth/me` capabilities) | NEEDS SETUP (Leo, after the staging deploy); UNVERIFIED |

Questions for Leo (one recommended answer each):
1. Should the production database also get the matrix at its first migrate (the same file)? Recommended: yes; otherwise the first production Admin has no screen and would need a hand step.
2. Is the audit row from a migration acceptable? Recommended: yes, one row `PERMISSION_MATRIX.SEEDED`; if the framework refuses it, Code stops and asks.

Owner checklist: reply `APPROVED` to build (this is Risk: high, so you merge it yourself). After the staging deploy, sign in as Admin and open Users or Backups; no computer is needed.

## Status

APPROVED by Leo on 2026-12-30 (answers 1 yes, 2 yes; scope widened to test files in `apps/api/src/database/` and `tools/migrate.int.test.mjs` by Leo's CONTINUE). Built: T1 migration 0026 and generator, T2 and T3 tests, T4 docs. `npm run test:db`: see PR result. Staging `auth/me` check: UNVERIFIED (Leo, after deploy).

