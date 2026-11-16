# Plan: fs-11

Issue #76. Task ID for commits: `FS-11` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-11), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan.

## Goal

- Problem: later modules need dropdown lists, a holiday calendar and one way to count working days. Without one service each module would lock, delete and count differently.
- Scope (four PRs, each one coherent unit): (1) `LookupService` (ENT-003); (2) `HolidayService` (ENT-004, CFG-020); (3) CFG-108 registered in the setting registry and `WorkingDayService` with stage-target vectors (RULE-065); (4) docs inside each PR's status lines (no separate docs PR; PR 4 is only the final DATA-MODEL and CONFIGURATION service-rule notes if PR 1 to 3 leave any).
- Out of scope: bundle versions (FS-12), job queue (FS-13), authentication and permissions (FS-14, FS-18; no controller here, so no PERM id yet), `apps/web`, deploy, any new dependency, any real data, any new setting other than CFG-108 (weights groups CFG-035/044/045/080 stay unregistered; no value for the three Admin-set stage targets).
- Success: the five acceptance items each have a named test; `npm test`, `npm run test:db`, lint, typecheck and `lint:layers` exit 0; no migration.
- Risks: "referenced" has no referencing tables yet; delete (rule B) points to a recycle bin that does not exist; calculation rule needs Leo's OK; the DB constraint `lookups_system_stays_active` cannot stop an UPDATE clearing `is_system` (db/migrations/README), so the service must guard it.

## Decisions that need Leo's OK (listed, not decided)

1. Calculation rule (separate OK): working-day counting. Proposed, not decided: day 0 is the start date; `addWorkingDays(start, n)` returns the nth working day after it, as the existing FS-06 kernel already does; a day is working when its ISO weekday is in CFG-108 and the date is not an active holiday; holidays apply nationwide and by scope as in decision 2; the Failed to Scheduled target is the plain parameter 7 (RULE-065); other stage targets are plain parameters with no default; the three Admin-set targets (CFG-060) get no value. Confirm or change.
2. Holiday scope: DATA-MODEL names no scope values (nullable; null = nationwide). Proposed: the working-day service takes an optional `scope`; it excludes holidays with no scope plus holidays whose scope equals the one asked for. No scope value is invented or seeded. Confirm or change.
3. "Referenced" lookup item: no table references a lookup yet (locations, visits and others arrive later). Proposed: `LookupService` takes a `LookupReferenceCheck` port (`isReferenced(tx, lookupId)`), whose default adapter in this slice reports "not referenced" because nothing references lookups yet; each later module registers its own check. The test uses a stub check that reports referenced. Confirm or change.
4. Delete rule B ("delete to Recycle bin, only when unreferenced; restorable"): there is no recycle table in the schema. Proposed: in this slice delete is a physical delete of an unreferenced, non-system row, with the audit row in the same transaction and history kept in the history table; the recycle bin and restore arrive with their own slice. Alternative: ship deactivate only and leave delete to the recycle-bin slice. Recommended: the proposal, since the acceptance asks for the delete rule. Confirm or change.
5. CFG-108 registration (acceptance 5): `{ key: 'CFG-108', valueType: 'json', group: ... }` with its default **1,2,3,4,5** and rule (1 to 7 entries, each 1 to 7, no repeats). The registry holds no default today and `getEffective` throws `CONFIG_MISSING` without a row (FS-10 rule). Proposed: the default is applied by a seed row (SeedRunner, FS-09) created through `save`, not by a fallback in `getEffective`, so no guessed default and no change to FS-10 behaviour. The rule is a pure validator in `packages/shared/src/settings-rules.ts`. Confirm or change.
6. Holiday dates: a holiday date change is a deactivate plus add, not an edit of `date` (history is kept; the unique key is date and scope). Edit allows name only. Confirm.

## Tasks

Four PRs, each Risk: high (write rules). After each PR Code stops until Leo taps Merge, then branches the next from updated `main` (no stacked PRs). Each PR adds one line to `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.

1. PR 1, lookups (Code, opus): `LookupService` with `add`, `edit` (label, sort_order only), `deactivate`, `delete`, `list(category)`. System items are locked: no edit, deactivate or delete, and `is_system` is never editable (guards the gap in migration 0003). Referenced items cannot be deleted (the check port, decision 3). Every change writes its audit and history row in the same transaction; optimistic `row_version`. Files: `apps/api/src/lookups/` (service, repository, reference-check port, module and specs), `apps/api/src/app.module.ts`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: edit, deactivate and delete of a system item each refused; delete of a referenced item refused and deactivate allowed; a forced failure rolls back row, audit and history; stale `row_version` gives `CONFLICT`.
2. PR 2, holidays (Code, opus): `HolidayService` with `add`, `rename`, `deactivate`, `list`. A second active or inactive row for the same date and scope is refused (maps `holidays_date_scope_unique` to a validation error); a null scope is a duplicate of a null scope. Same transaction audit and history. Delete follows decision 4. Files: `apps/api/src/holidays/` (service, repository, module and specs), `apps/api/src/app.module.ts`, status docs. Check: duplicate date and scope refused (null and non-null); history row per change; deactivated holiday kept in the list with `is_active=false`.
3. PR 3, working-day service and CFG-108 (Code, opus): pure `workingWeekdaysRule` in `packages/shared/src/settings-rules.ts`; CFG-108 added to `SETTING_DEFINITIONS` only; `WorkingDayService` with `isWorkingDay`, `addWorkingDays`, `countWorkingDays`, `dueDate(start, targetDays, scope?)` that reads the weekdays through `SettingsService.getEffective('CFG-108', date)` (Clock port for today) and active holidays through the holiday repository, then calls the pure `dates` kernel with them (the kernel never reads either). Vectors: Failed to Scheduled = 7 working days across a weekend and a holiday; changed weekdays (for example 1 to 6); a holiday that falls on a non-working weekday; stage targets other than 7 passed as plain parameters. Files: `packages/shared/src/settings-rules.ts` and its test, `apps/api/src/settings/setting-registry.ts`, `apps/api/src/working-days/` (service, module and specs), `apps/api/src/app.module.ts`, status docs, `docs/CONFIGURATION.md` (CFG-108 status note). Check: CFG-108 is the only registered key and CFG-035/044/045/080 are absent (test); invalid lists (0 or 8 entries, value 0 or 8, repeats) refused; vectors pass; the kernel files `packages/shared/src/dates.ts` are untouched.
4. PR 4, docs only, if needed (Code, sonnet): DATA-MODEL ENT-003 and ENT-004 service-rule notes (as ENT-001 has for FS-10). Skipped if PR 1 to 3 already carry them. Files: `docs/DATA-MODEL.md`, status docs.

Commits: one per task, each starting `FS-11:`; the plan commit is `FS-11: plan (awaiting approval)`. Per D083, Code checks this plan against the request first; each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 system lookups locked; 2 referenced lookup not deletable, unreferenced follows delete rule, audit in same transaction; 3 holidays unique per date and scope, add, deactivate, list, history kept; 4 working-day service with CFG-108 via getEffective and Clock, kernel pure, stage-target vectors; 5 CFG-108 registered alone with default and rule, weights unregistered; 6 small PRs; 7 calculation rule listed as a decision; 8 out of scope respected; so N = 8).

Model plan: build opus for every PR (write rules, calculation rule); review opus on every PR (risk: write rules and a calculation); fix sonnet first, opus on a second attempt

## Tests

- Jest in `apps/api` and `packages/shared` (`npm test`) and database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL`; CI has the Postgres 16 service). No new dependency, no migration (if one is needed, Code stops and asks: separate OK).
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass; every acceptance item has a named test; the diff stays within Files in scope.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and checks CI is green on it.

## Merge plan

- Branches: `claude/fs-11` for this plan; build branches `claude/fs-11-lookups`, `claude/fs-11-holidays`, `claude/fs-11-working-days`, `claude/fs-11-docs`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Release policy: no deploy.
- Commits: FS-11: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-11.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/DATA-MODEL.md, docs/CONFIGURATION.md, apps/api/src/lookups/, apps/api/src/holidays/, apps/api/src/working-days/, apps/api/src/settings/setting-registry.ts, apps/api/src/settings/settings.int.spec.ts, apps/api/src/app.module.ts, packages/shared/src/settings-rules.ts, packages/shared/src/settings-rules.test.ts

APPROVED by Leo on 2026-11-14 (all six decisions accepted with the proxy conditions on issue #76)


## Status

- PR 1 (lookups, branch `claude/fs-11`): built, in review. `npm run test:db -w apps/api` 14 suites, 140 tests passed; typecheck, lint, lint:layers pass. PRs 2 to 4 wait for Leo's Merge of the previous PR.
- PR 2 (holidays, branch `claude/fs-11-holidays`): built, in review. `npm run test:db -w apps/api` 15 suites, 152 tests passed; typecheck, lint, lint:layers pass.
- PR 3 (CFG-108 and working days, branch `claude/fs-11-working-days`): built, in review. `npm test` exit 0; `npm run test:db` 16 suites, 164 tests passed; typecheck, lint, lint:layers pass. Decision recorded: the CFG-108 value is stored as JSON text (`[1,2,3,4,5]`); the rule is enforced on read by `WorkingDayService`. Fix round (2026-11-16, proxy audit FIX on issue #76): the rule is now also enforced on write, in `SettingsService.save` and `saveGroup`, before any query; `apps/api/src/settings/settings.service.ts` and `settings.service.spec.ts` were added to this PR's files by the proxy's CONTINUE on #76 (the `Files in scope` line above is unchanged, so the merge stays with Leo). The read-side check is kept as a defence.
- 2026-11-16: PR 1 merged as #77 (`0dc5be4`), PR 2 as #78 (`46a1571`), PR 3 as #79 (`576ba7b`), each by Leo's Merge tap.
- PR 4 (docs only, branch `claude/fs-11-docs`): built, in review. Changes `docs/DATA-MODEL.md`, `docs/CONFIGURATION.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this file; no code. `npm test` result is in the phase 2 result on issue #76.
