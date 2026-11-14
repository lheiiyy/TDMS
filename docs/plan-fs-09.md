# Plan: fs-09

Issue #66. Task ID for commits: `FS-09` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-09), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice) and also the schema OK for `id_counters` below. Workflow: /plan, then /execute-plan.

## Goal

- Problem: every later module (FS-10 onward) needs the same repository rules: one transaction per request, safe edits when two people save the same record, IDs that never repeat, list reads that cannot forget their scope, and seeds that cannot touch production. Without a base, each module invents its own.
- Users: Leo (owner and reviewer); later services and the Code and Lead tasks that build them.
- Value: the rules are enforced once, in code and in the database, and every later module inherits them.
- Scope: (a) migration `0005` creating `id_counters` and an allocator that uses the FS-07 ID kernel; (b) unit of work (one transaction per request; audit and history written inside it) and the `row_version` conflict (a stale write gives 409 with the current record); (c) a mandatory scope argument on list reads; (d) a seed framework that refuses to run in production.
- Out of scope: services for settings, lookups and holidays (FS-10, FS-11), authentication and users (FS-14), `apps/web`, deploy, any new dependency, any real data. The tag `schema-core` is set by Leo at the end, not by Code.
- Success metrics: the six acceptance items of the request pass; migrations run up from empty, a second `up` changes nothing, `down` returns to the state before `0005`; `npm test`, `npm run test:db`, lint, typecheck and `lint:layers` exit 0.
- Risks: concurrency bugs in the allocator (covered by a parallel test); a conflict response that leaks fields (the 409 carries only the current record the caller may already read); scope design is a permission-adjacent rule (see decision 3).
- Effort: L, four PRs.

### Table this slice creates (for Leo's schema OK)

| Table | Class | Purpose in plain words |
| --- | --- | --- |
| `id_counters` | SYS | One row per ID prefix and year. It stores the last number used, so the next record gets the next number. The number only goes up, is never reset and is never reused. The database itself rejects a decrease and a delete. |

Columns (DATA-MODEL ENT-002 says "prefix, year, last_value"): `prefix` text, `year` smallint (0 means the prefix has no year part), `last_value` integer, `updated_at` timestamptz. Primary key `(prefix, year)`. No `row_version`, no audit columns: the table is internal to the allocator and has no user-facing edit.

### Decisions that need Leo's OK (schema OK on this issue)

1. `id_counters` columns and primary key as above. `year` is the year of the record date, taken from the caller, never from the clock (DATA-MODEL §2, §8). `prefix` has a CHECK against the FS-07 registry, as for other tables in FS-08.
2. Allocation uses a single atomic statement (`INSERT ... ON CONFLICT (prefix, year) DO UPDATE SET last_value = id_counters.last_value + 1 RETURNING last_value`), which locks the row for the transaction. The allocation is part of the caller's transaction: if the transaction rolls back, the number is reused only when the counter row rolled back with it, which is acceptable. Gaps are not a defect; repeats are. A trigger rejects UPDATE that lowers `last_value` and any DELETE.
3. Mandatory scope: the scope is a required typed argument of every repository list method (a type error if omitted) and a runtime refusal in the repository base if it is missing or empty. This slice only defines the argument and the refusal; which scopes exist (own, team, area, all) belongs to the permission slices (FS-18). FS-09 ships a neutral `Scope` type with an explicit `all` value. Confirm or change.
4. Conflict: a write carries the `row_version` the caller read; the repository base runs `UPDATE ... WHERE id = $1 AND row_version = $2`, bumps the version, and on zero rows reloads the record and throws the existing `CONFLICT` AppError (FS-05) whose `current` field is that record. No new error code.
5. Unit of work: one `prisma.$transaction` per request through an interceptor and an injectable `UnitOfWork`; audit and history writers keep using `assertTransaction` (FS-08), so they can run only inside it. No new dependency.
6. Seed framework: a `SeedRunner` that reads `APP_ENV` and throws before any query when it is `production` (or missing, fail-closed). Seeds are idempotent and listed in order. No seed data is added in this slice; FS-10 and FS-18 add the seeds.
7. `apps/api/prisma/schema.prisma` is regenerated for `id_counters` only (query client, D081).

## Architecture

- Components (all in `apps/api/src/database/` unless noted): `id-counter.repository.ts` and `id.service.ts` (allocator on the FS-07 `format`), `unit-of-work.ts` plus its interceptor, `base.repository.ts` (row_version update, required-scope list), `seed/seed-runner.ts`. Shared pure types (`Scope`) in `packages/shared`. Layers hold: only repositories touch the driver; rules stay pure.
- Data flow: request -> interceptor opens the transaction -> service calls repository (allocator, versioned write) -> audit and history written on the same `tx` -> commit, or rollback on any error and the all-exceptions filter returns the envelope.
- Schema change: migration `0005_id_counters.up.sql` and `.down.sql` only.
- Migration path: plain SQL via `tools/migrate.mjs`; `down` drops `id_counters` and its trigger.
- Key decisions: single-statement upsert for allocation (no race, no advisory lock needed); fail-closed seed guard (a missing `APP_ENV` is treated as production); scope refusal at both type and runtime level.

## Tasks

Four PRs. After each PR Code stops until Leo taps Merge, then branches the next from updated `main` (no stacked PRs). PR 1 and PR 2 are Risk: high (`db/migrations`, transaction code), with the Lead's Opus-tier review and the proxy audit. PR 3 and PR 4 are Risk: normal in themselves, but they sit in the same slice, so Leo may tap Merge for all four; the plan lists them as high to be safe. Each PR adds one line to `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.

1. PR 1, `id_counters` and allocator (Code): migration `0005` up and down, regenerated `schema.prisma`, `IdCounterRepository`, `IdService.allocate(prefix, date, tx)`. Files: `db/migrations/0005_*`, `apps/api/prisma/schema.prisma`, `apps/api/src/database/id-*.ts` and specs. Check: 50 parallel allocations on the same prefix and year return 50 distinct, consecutive numbers; counter cannot be lowered or deleted; up, re-run, down all pass; the ID matches the FS-07 format.
2. PR 2, unit of work and `row_version` conflict (Code): `UnitOfWork`, interceptor, `BaseRepository.updateVersioned`. Files: `apps/api/src/database/unit-of-work*.ts`, `base.repository*.ts`, the app module wiring. Check: a forced failure after a business write and its audit row rolls both back; a stale write returns 409 with the current record in the envelope; a fresh write bumps `row_version` by 1.
3. PR 3, mandatory scope on list reads (Code): `Scope` type in `packages/shared`, `BaseRepository.list(scope, ...)`. Check: a type test (`@ts-expect-error`) shows a list call without a scope does not compile; a runtime test shows an empty or missing scope throws; `lint:layers` passes.
4. PR 4, seed framework and docs (Code): `SeedRunner`, `tools` or `apps/api` entry script, docs. Check: a test shows the runner throws before any query when `APP_ENV` is `production` or unset; a seed runs twice without duplicates in a non-production test database; `docs/DATA-MODEL.md` ENT-002 gets the column list; `docs/PROJECT-STATE.md` Open line updated, naming `schema-core` as Leo's tag.

Commits: one per task, each starting `FS-09:`; the plan commit is `FS-09: plan (awaiting approval)`. Per D083, Code checks this plan against the request first and each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 id_counters migration and allocator; 2 unit of work with audit and history in the same transaction; 3 row_version conflict returns 409 with the current record; 4 IDs never repeat under parallel allocation; 5 list without a scope cannot be written, with a test; 6 seed framework refuses production, with a test; 7 tag `schema-core` named, set by Leo; 8 split into small PRs; 9 plain-English table of id_counters; 10 diff limited to the files in scope).

Model plan: build opus for PR 1 and PR 2 (migration, locking, transactions) and sonnet for PR 3 and PR 4 (types, guard, docs); review opus on every PR (hard stop, risk path db/migrations and transaction code); fix sonnet first, opus on a second attempt

## Tests

- Jest in `apps/api` and `packages/shared` (`npm test`) and the database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL` and the Postgres 16 service in CI). No new dependency.
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass; migrations run up from empty, a second `up` changes nothing, `down` returns to the state before `0005`; every acceptance item has a named test.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and checks CI is green on it.

## Merge plan

- Branches: `claude/fs-09` for this plan; build branches `claude/fs-09-id-counters`, `claude/fs-09-uow`, `claude/fs-09-scope`, `claude/fs-09-seed`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Commit reference format: `Commits: FS-09: <what changed>`.
- Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: db/migrations/, apps/api/src/, apps/api/prisma/, packages/shared/src/, docs/plan-fs-09.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/DATA-MODEL.md

## Readiness

| Item | Status | Evidence / note |
| --- | --- | --- |
| Repository access, labels, loop skill, CI workflows | READY | readiness check on lheiiyy/tdms |
| Merge method (merge commit) | READY | allowed |
| Postgres 16 for `test:db` | READY (CI) / NEEDS SETUP (local) | CI has the service; a local run needs `docker-compose.yml` and `TEST_DATABASE_URL` |
| Rulesets / branch protection | UNVERIFIED | private repo on a free plan; the loop's `merge` command is the gate |
| `id_counters` schema | NEEDS SETUP | Leo's schema OK on this issue |
| Scope design (decision 3) | NEEDS SETUP | Leo confirms the neutral `Scope` type |
| Secrets, hosting, external APIs, new dependency | NOT REQUIRED | none |
| Deploy | NOT REQUIRED | release policy: no deploy |

Checklist for Leo: (1) reply `APPROVED` to give the slice and the `id_counters` schema OK, or `REVISE: <notes>`; (2) tap Merge on each PR yourself; (3) at the end set the tag `schema-core`.

APPROVED by Leo on 2026-11-13

## Status

- PR 1 (id_counters and allocator): merged (#67, 01a8b3b).
- PR 2 (unit of work, row_version conflict): merged (#68, ea197c9). Earlier note: built on `claude/fs-09-uow`. `npm test` 87/87, `npm run test:db` 113/113, lint, typecheck, lint:layers pass. The 409 reply is done in the all-exceptions filter (no AppError-to-HTTP mapping existed); only CONFLICT is mapped, other codes join with their slices. PR 2 to 4 not started (each waits for the previous merge).
- Decision: `apps/api/prisma/schema.prisma` has no models (the file is generator and datasource only; models come from `db:pull`), so there is nothing to regenerate; the allocator uses raw SQL in the repository.
- Test results (PR 1, local Postgres 16): `npm test` pass; `npm run test:db` pass for the api suites (105 tests); lint, typecheck, lint:layers pass; migrate up, second up (no-op), down, up pass.
- PR 3 (mandatory scope on list reads): merged (#69, c434829). Built on `claude/fs-09-scope`. `Scope` is `{ kind: 'all' }` only (decision 3); `list` adds no filter for `all` and refuses anything else. Local Postgres 16: `npm test` 87/87 plus shared node tests; `npm run test:db` 117/117; lint, typecheck, lint:layers pass. PR 4 (seed framework) not started.
- PR 4 (seed framework and docs): built on `claude/fs-09-seed`; in review. `SeedRunner` allows only `APP_ENV` development, test or staging (fail-closed); DATA-MODEL ENT-002 columns were already added in PR 1, so no DATA-MODEL change here. No entry script (no seeds exist yet; FS-10 adds the first). Local Postgres 16: `npm test` pass; `npm run test:db` 125/125; lint, typecheck, lint:layers pass. After Leo merges PR 4, Leo sets the tag `schema-core`.
