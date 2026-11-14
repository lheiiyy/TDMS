# Plan: fs-10

Issue #71. Task ID for commits: `FS-10` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-10), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan.

## Goal

- Problem: every later module reads business settings (weights, pass marks, targets). Without one service, each module would version, validate and default them differently, and a saved result could change when a setting changes.
- Users: Leo (owner and reviewer); the services built from FS-11 onward that read settings; Admin through the later settings screens.
- Value: one place enforces insert-only versions, no backdating, whole-group validation, one winner on a clash, and no guessed defaults (CONFIGURATION R2, R7, R14; API-007, API-012).
- Scope: the settings service in `apps/api`: (a) a Clock port (the only source of "today"); (b) a read side: effective value of a key on a date, and `CONFIG_MISSING` when no approved value exists; (c) a write side: insert a new version that supersedes the current head, refuse backdating, 409 on a clash, audit row in the same transaction; (d) group validation of settings that must total 100, as one group.
- Out of scope: lookups, holidays, working-day service (FS-11); bundle versions (FS-12); authentication and permissions (FS-14, FS-18; the PERM id on the endpoints is a placeholder, PERM-112 as in API-CONTRACT `settings.set`); `apps/web`; deploy; any new dependency; any real data; any seed of real setting values.
- Success metrics: the six acceptance items of the request each have a named test; `npm test`, `npm run test:db`, lint, typecheck, `lint:layers` exit 0.
- Risks: a race on two savers (covered by a parallel test); a weights rule decided by Code instead of Leo (see decisions); the "today" taken from the wrong place (the Clock port is the only source, tested with a fixed clock).
- Effort: L, three PRs (the issue suggested four; docs ride inside each PR's status lines, see Tasks).

## Decisions that need Leo's OK (listed, not decided)

1. Scoring or calculation rule (separate OK, CLAUDE.md): which settings form a "must total 100" group. CONFIGURATION names them: CFG-035 component weights, CFG-044 certification weights, CFG-045 feedback weights, CFG-080 KRA weights. This slice builds only the generic rule "a group declared as total-100 is refused unless its values are whole numbers that sum to 100, checked on the whole group in one save". It does NOT register CFG-035/044/045/080 or any value; their registration waits for Leo's OK on the group list. Confirm or change.
2. Setting definitions (key, value type, group, who may change) are code constants in a registry file. This slice ships the registry type and an empty registry plus test-only fixtures; real keys come from CONFIGURATION in the slices that own them (no invented settings or defaults). A key not in the registry is refused. Confirm or change.
3. Effective-date rule: effective_from earlier than today is refused (R2); today (zone per CFG-104, from the Clock port) and later are allowed. Month-start rulesets (CD-32, still a proposal) are NOT enforced here. Confirm.
4. Conflict: the writer sends the id of the head it read (`supersedes_id`, or none for a first version). A different head gives `CONFLICT` with the current head as `current` (API-CONTRACT, FS-09 rule). The database unique `settings_supersedes_id_unique` is the last guard: a lost race maps to the same 409. No schema change, no migration.
5. "Pending" means no row for the key. The read returns the existing `CONFIG_MISSING` error code (API-CONTRACT) and never a default.
6. Same-day replace: the table has `unique(setting_key, effective_from)`, so a second version for the same key and date is refused as a conflict, not overwritten. Confirm.

## Architecture

- Components (`apps/api/src/settings/` unless noted): `clock.port.ts` (Clock port, `SystemClock` adapter; a fixed clock for tests); `setting-registry.ts` (definitions); `settings.repository.ts` (only place with SQL on `settings`); `settings.service.ts` (read, write, rules wiring); `settings.module.ts`. Pure rules (`packages/shared/src/settings-rules.ts`): total-100 group check, backdating check taking `today` as an argument (no clock read in rules).
- Data flow: service opens the unit of work, reads the head, runs pure rules with `today` from the Clock, inserts the new version through the repository, writes the audit row with the FS-08 AuditWriter on the same `tx`; any error rolls everything back and the filter returns the envelope.
- Schema change: none. FS-08 migration 0003 already enforces insert-only and the supersedes chain. If the build finds a need for one, Code stops and asks (separate OK).
- Controller: not in this slice (no permission layer yet); the service is called by tests. The HTTP endpoint and PERM id come with FS-18.
- Key decisions: Clock is a port so rules never read time; the head check plus the unique constraint give one winner; the registry is empty so nothing is invented.

## Tasks

Three PRs. After each PR Code stops until Leo taps Merge, then branches the next from updated `main` (no stacked PRs). Each PR adds one line to `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; PR 3 also updates `docs/DATA-MODEL.md` ENT-001 with the service rules.

1. PR 1, read side and CONFIG_MISSING (Code): Clock port, registry type, repository read (`headOf`, `effectiveOn(key, date)`), service read that throws `CONFIG_MISSING` when absent. Files: `apps/api/src/settings/` (clock, registry, repository, service, module and specs), `apps/api/src/app.module.ts`. Check: a key with no row returns `CONFIG_MISSING`, never a default; the value effective on a date is the latest version with effective_from on or before it; a key not in the registry is refused (acceptance 5).
2. PR 2, write side: versions, no backdating, conflict, audit (Code): `SettingsService.save`, repository insert, pure backdating rule in `packages/shared/src/settings-rules.ts`. Check: a new version inserts a row and the old row is unchanged (acceptance 1); effective_from before the Clock's today is refused, today is accepted (2); two parallel saves on the same head give one success and one 409 with `current` (4); a forced failure after the insert rolls back the row and its audit row, and a successful save has exactly one audit row in the same transaction (6).
3. PR 3, group validation and docs (Code): total-100 group rule in `packages/shared/src/settings-rules.ts`, `SettingsService.saveGroup` (all keys of the group saved in one transaction or none). Check: a group totalling 99 or 101, or with a non-whole value, is refused as a whole and no row is written; a group totalling 100 saves every key atomically (3); docs updated.

Commits: one per task, each starting `FS-10:`; the plan commit is `FS-10: plan (awaiting approval)`. Per D083, Code checks this plan against the request first and each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 new version never alters an old one; 2 no backdating from the Clock port; 3 total-100 group validated as one group; 4 two simultaneous savers give one 409; 5 pending setting returns CONFIG_MISSING, no default; 6 audit row in the same transaction; 7 split into small PRs; 8 scoring rule listed as a decision; 9 out of scope respected).

Model plan: build sonnet for PR 1 and opus for PR 2 and PR 3 (write rules, concurrency, group rule); review opus on every PR (risk: write rules and the weights rule); fix sonnet first, opus on a second attempt

## Tests

- Jest in `apps/api` and `packages/shared` (`npm test`) and database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL`; CI has the Postgres 16 service). No new dependency.
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass; every acceptance item has a named test; the diff stays within the files named in Files in scope.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and checks CI is green on it.

## Merge plan

- Branches: `claude/fs-10` for this plan; build branches `claude/fs-10-read`, `claude/fs-10-write`, `claude/fs-10-group`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Commit reference format: `Commits: FS-10: <what changed>`.
- Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/api/src/settings/, apps/api/src/app.module.ts, packages/shared/src/, docs/plan-fs-10.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/DATA-MODEL.md

## Readiness

| Item                                                                            | Status                           | Evidence / note                                                                    |
| ------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| Repository access, labels, loop skill, CI workflows                             | READY                            | readiness check on lheiiyy/tdms                                                    |
| Merge method (merge commit)                                                     | READY                            | merge commits allowed                                                              |
| FS-08 settings table, FS-09 UnitOfWork, updateVersioned, IdService, AuditWriter | READY                            | merged on main (#67 to #70)                                                        |
| Postgres 16 for `test:db`                                                       | READY (CI) / NEEDS SETUP (local) | CI has the service; a local run needs `docker-compose.yml` and `TEST_DATABASE_URL` |
| Rulesets / branch protection                                                    | UNVERIFIED                       | private repo on a free plan; the loop's `merge` command is the gate                |
| Which settings are total-100 groups (decision 1)                                | NEEDS SETUP                      | Leo's OK; none registered until then                                               |
| Setting registry contents (decision 2)                                          | NEEDS SETUP                      | Leo confirms an empty registry in this slice                                       |
| Schema change                                                                   | NOT REQUIRED                     | migration 0003 is enough                                                           |
| Secrets, hosting, external APIs, new dependency                                 | NOT REQUIRED                     | none                                                                               |
| Deploy                                                                          | NOT REQUIRED                     | release policy: no deploy                                                          |

Checklist for Leo: (1) reply `APPROVED` to give the slice and the decisions 1 to 6 as written, or `REVISE: <notes>` (one batch of answers); (2) tap Merge on each PR yourself.

APPROVED by Leo on 2026-11-14

## Status

- PR 1 (read side and CONFIG_MISSING): built on `claude/fs-10-read`; `npm test`, lint, typecheck and lint:layers pass locally; `test:db` runs in CI (no local Postgres).
- Decisions 1 to 6 confirmed by Leo; decision 1 limited to the generic rule, no CFG-035/044/045/080 registered; registry empty.
- PR 2 (write side): built on `claude/fs-10-write`; `npm test` (api 98 tests, shared and others pass), `npm run test:db` (130 tests, local PostgreSQL 16), lint, typecheck, lint:layers pass. Parallel-saver test gives one winner and one `CONFLICT`.
- PR 3 (group validation and docs): built on `claude/fs-10-group`; pure `checkGroupTotal`, `SettingsService.saveGroup` (atomic), DATA-MODEL ENT-001 updated; no group registered.
