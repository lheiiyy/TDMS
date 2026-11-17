# Plan: fs-12

Issue #81. Task ID for commits: `FS-12` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-12), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan. Status document: `docs/PROJECT-STATE.md` (and `docs/CHANGELOG.md`); Code updates them, no new status file.

## Goal

- Problem: a saved result must keep the rules that produced it (CONFIGURATION R4, D008). CD-38 (Adopted by Leo, 2026-10-08; DECISION-GATE PROP-006 Approved) says each result stores one bundle-version stamp (DM-A0). No bundle table or service exists yet.
- Users: Leo (owner); later module slices that save results (DM-A1..A12).
- Scope (three PRs): (1) migration `0006_settings_bundles` and the DATA-MODEL entity rows; (2) `BundleService` (create a version, read the version in force); (3) the result-stamp contract and read path with vectors, and the docs.
- Out of scope: the result tables themselves (DM-A1..A12 stay in their modules; this slice gives the stamp column contract and a test double only), job queue (FS-13), authentication and permissions (FS-14, FS-18; no controller here, so no PERM id yet), `apps/web`, deploy, any new dependency, any real data, registering any setting or bundle (CFG-035/044/045/080 and every BND- bundle stay unregistered).
- Success: PLAN acceptance "a result saved with bundle version N still reads N after a change" has a named `test:db` case; the five request acceptance items each have a named test; `npm test`, `npm run test:db`, lint, typecheck and `lint:layers` exit 0.
- Risks: DATA-MODEL names the bundle tables only in DM-A0 (no entity row, no prefix, no columns), so the schema below is a proposal that needs Leo's OK; the member settings of every documented bundle are not registered yet, so the real bundle list is empty in this slice; the ID registry gains prefixes, which touches `id_counters`.

## Decisions that need Leo's OK (listed, not decided)

Nothing below is built until Leo confirms it (and the proxy session gives its OK on the schema). Sources: DATA-MODEL §1.1, §2, §15 (DM-A0), P10; CONFIGURATION R1 to R8, §2.1, CD-32, CD-34, CD-38.

1. Schema (separate OK, migration `0006_settings_bundles`). Two tables, proposed as ENT-008† and ENT-009† (the next free numbers in DATA-MODEL §5):
   - `settings_bundles` (name from DM-A0), profile VER, one row per bundle version: `id`, `bundle_key`, `version_no` (integer, 1, 2, 3 per `bundle_key`), `effective_from` (date), `set_by`, `reason`, `supersedes_id`, `created_at`. Unique `(bundle_key, version_no)` and `(bundle_key, effective_from)`; the same supersedes chain constraints as `settings` (superseded at most once, same key, never itself). Insert-only by trigger (UPDATE, DELETE, TRUNCATE rejected), as `settings` is.
   - `settings_bundle_members`, profile APP, one row per member (rows, not a blob, P10): `id`, `bundle_version_id` (FK to `settings_bundles`), `setting_key`, `setting_version_id`, `created_at`. Unique `(bundle_version_id, setting_key)`; composite FK `(setting_version_id, setting_key)` to `settings (id, setting_key)`, so a member always points at a real version of that key. Insert-only by trigger. No `created_by`: the writer is `set_by` on the bundle row.
   - History code V (the rows are the history); audit row `SETTING_BUNDLE.CREATED` in `audit_log`. No `row_version`: VER and APP rows are never edited (see decision 6).
2. ID prefixes: the FS-07 registry has no prefix for a bundle. Proposed new † prefixes, 6 digits, no year: `SBV-000000` (bundle version) and `SBM-000000` (member row). This changes `packages/shared/src/ids.ts`, DATA-MODEL §2 and the `id_counters` CHECK (extended in migration `0006`, as the `0005` note requires). Alternative: only `SBV-`, and `settings_bundle_members` keyed by `(bundle_version_id, setting_key)` with no `id`, as a named exception in the schema lint. Recommended: two prefixes (no new lint exception). Confirm or change, including the letters.
3. Which bundles exist: CONFIGURATION §2.1 lists seven (BND-TRN-TIMELINE, BND-TRN-GRADE, BND-TL-CERT, BND-CERT-VALIDITY, BND-CAPAR-SLA, BND-SH, BND-KPI). None of their member keys is registered in `SettingRegistry` (only CFG-108 is, and it belongs to no bundle). Proposed: a code `BundleRegistry` (bundle key and its member setting keys), empty in the real build, as FS-10 did for total-100 groups; each module slice registers its bundle with its settings. Tests use a test registry with test-only keys. No bundle name or member is invented here. Confirm or change.
4. When a bundle version is made (write rule, separate OK; CONFIGURATION R7 "saved atomically as one bundle version"): `BundleService.saveBundle({ bundleKey, items, effectiveFrom, supersedesId, userId, reason })` in one transaction: saves a new settings version for each member whose value is given (same rules as `SettingsService.save`: registered rule, no backdating CD-32, after the current head), then inserts bundle version N+1 with one member row per member key, pointing at that key's version in force on `effectiveFrom`. `SettingsService.save` and `saveGroup` refuse a key that is a member of a registered bundle (`BUNDLE_ONLY`, like `GROUP_ONLY`), so a member can only change through a new bundle version. A bundle version is refused when a member has no version in force on `effectiveFrom` (`CONFIG_MISSING`), and `effectiveFrom` must be today or later and after the bundle's current head. Confirm or change.
5. Guards in the database: (a) a member row is refused when its settings version has `effective_from` later than the bundle version's `effective_from` (no future member); (b) a member row can be added only in the transaction that created its bundle version, so an old version can never gain a member. Proposed as triggers in `0006`, with the service checking the same rules first. If (b) cannot be made reliable in PostgreSQL 16, Code stops and asks. Alternative: service checks only. Recommended: triggers. Confirm or change.
6. "Optimistic row_version" (request item 4): the VER profile has no `row_version` (DATA-MODEL §1.1). Proposed: the same optimistic rule as ENT-001, where the writer sends the head it read (`supersedesId`); a different head or a lost race gives `CONFLICT` with the current head. Confirm that this meets the item.
7. Which version is in force (CD-34, R3): `BundleService.getEffective(bundleKey, date?)` returns the latest version with `effective_from` on or before the date (today from the Clock port when no date is given), with its member rows and their stored values; no version gives `CONFIG_MISSING`, never a default. Which date a module passes (enrollment or grade confirmation, CD-34) is that module's rule and is not decided here.
8. Stamp contract (DM-A0): a result table holds one column, named as DM-A1..A12 name it per module, `text not null`, foreign key to `settings_bundles (id)`. The read path is `BundleService.getVersion(id)`: the bundle version and its members' values exactly as saved. This slice ships the contract as a DATA-MODEL note and a test double (a result table created inside the integration spec only, no migration). DM-A0 says the existing `settings_version_id` "points to one bundle version"; changing ENT-042 itself is left to its module. Confirm.

## Tasks

Three PRs, each Risk: high (migration or write rule): the Lead reviews on the Opus tier, the proxy session audits (`PASS` or `FIX`), and Leo taps Merge himself. After each PR Code stops until Leo merges it, then branches the next from updated `main` (no stacked PRs). Each PR adds its line to `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` and ends with a report of at most 10 lines.

1. PR 1, schema (Code): migration `0006_settings_bundles` (up and down) per decisions 1, 2 and 5; prefixes in the ID registry; DATA-MODEL §2 and the two entity rows; migration notes; Prisma schema regenerated with `db:pull`; schema lint lists (append-only tables, pending `set_by` key). Files: `db/migrations/0006_settings_bundles.up.sql`, `db/migrations/0006_settings_bundles.down.sql`, `db/migrations/README.md`, `packages/shared/src/ids.ts`, `packages/shared/src/ids.test.ts`, `apps/api/prisma/schema.prisma`, `apps/api/src/database/` (schema lint, id counter specs, new `settings-bundles.int.spec.ts`), `docs/DATA-MODEL.md`, status docs. Check: migrations run up from empty, down and up again; a second `up` changes nothing; UPDATE, DELETE and TRUNCATE on both tables are rejected; a member with a wrong key, a future settings version or a late insert is rejected; `SBV` and `SBM` allocate through `IdService`.
2. PR 2, bundle service (Code): `BundleRegistry` (empty real list), `BundlesRepository` (the only SQL on the two tables), `BundleService.saveBundle`, `getEffective` and `getVersion`, the `BUNDLE_ONLY` guard in `SettingsService`, audit row in the same transaction. Rules stay pure and read no clock (Clock port only in the service). Files: `apps/api/src/settings/` (bundle registry, repository, service, module wiring and specs; `settings.service.ts` and its specs for the guard), `apps/api/src/app.module.ts` only if wiring needs it, status docs. Check: a member change gives version N+1 and version N's rows are unchanged; a stale `supersedesId` gives `CONFLICT`; a backdated date is refused; a missing member version or no bundle version gives `CONFIG_MISSING`; a forced failure rolls back settings rows, bundle rows and the audit row together; `save` of a member key gives `BUNDLE_ONLY`; the real registry is empty (test).
3. PR 3, result stamp and docs (Code): the stamp read path and vectors with a test-double result table (decision 8): save a result with version N, change a member (version N+1), read the result again: it returns N and the old member values; `getEffective` by date returns N before the new date and N+1 from it. Docs: DATA-MODEL §15 (DM-A0 stamp contract note, heading no longer "pending CD-38") and service rules on the two entities; CONFIGURATION CD-38 status note and the §2.1 sentence that still calls PROP-006 a proposal. Files: `apps/api/src/settings/` (stamp spec and any small read helper), `docs/DATA-MODEL.md`, `docs/CONFIGURATION.md`, status docs. Check: the vectors pass in `test:db`; no migration and no result table in `db/migrations`.

Commits: one per task, each starting `FS-12:`; the plan commit is `FS-12: plan (awaiting approval)`. Per D083, Code checks this plan against the request first; each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 bundle version immutable, member change makes a new version; 2 result stamp is one reference and still reads N with its values, `test:db` case; 3 version in force by date through the merged settings rules, no backdating, no future member version; 4 audit and history in the same transaction, optimistic concurrency, SQL only in a repository, no clock in rules, `CONFIG_MISSING`; 5 DATA-MODEL entity rows, CONFIGURATION CD-38 note, PROJECT-STATE and CHANGELOG; 6 schema proposed from DM-A0, PROP-006 and P10 with Leo's and the proxy's OK before any build; 7 small PRs, each Risk: high; 8 out of scope respected; 9 checks per PR and a report of at most 10 lines; so N = 9).

Model plan: build sonnet; review opus (risk path db/migrations/ and write rules); fix opus, opus on a second attempt

## Tests

- Jest in `apps/api` and `packages/shared` (`npm test`) and database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL`; CI has the Postgres 16 service). The migration runner test (`tools/migrate.int.test.mjs`) covers up from empty. No new dependency.
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck` and `npm run lint:layers` pass; migrations run up from empty and a repeated `up` is a no-op; every request acceptance item has a named test; the diff stays within Files in scope.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and confirms CI is green on it (`Request check: N of N`).

## Merge plan

- Branches: `claude/fs-12` for this plan; build branches `claude/fs-12-schema`, `claude/fs-12-service`, `claude/fs-12-stamp`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Release policy: no deploy.
- Commits: FS-12: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-12.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/DATA-MODEL.md, docs/CONFIGURATION.md, db/migrations/0006_settings_bundles.up.sql, db/migrations/0006_settings_bundles.down.sql, db/migrations/README.md, packages/shared/src/ids.ts, packages/shared/src/ids.test.ts, apps/api/prisma/schema.prisma, apps/api/src/database/, apps/api/src/settings/, apps/api/src/app.module.ts

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repository, labels, skill, issue form, CI workflows, merge commits | READY | `readiness.py` run on 2026-11-16; 0 open PRs |
| Gate CD-38 | READY | CONFIGURATION CD-38 "Adopted (Leo, 2026-10-08)"; DECISION-GATE PROP-006 Approved |
| Base slices FS-10, FS-11 | READY | merged (#75, #77 to #80) |
| Schema for the bundle tables | NEEDS SETUP | not in DATA-MODEL; decisions 1, 2 and 5 need Leo's OK and the proxy OK; blocks PR 1 |
| Write rule and stamp contract | NEEDS SETUP | decisions 3, 4, 6, 7 and 8 need Leo's OK; block PR 2 and PR 3 |
| PostgreSQL for `test:db` | READY in CI | Postgres 16 service in the workflow; not available in a cloud session |
| Rulesets | UNVERIFIED | cannot be read on this GitHub plan; Leo checks Settings, Rules; no effect on the build |
| Deploy, hosting, external APIs | NOT REQUIRED | release policy: no deploy |

Leo's checklist: (1) answer decisions 1 to 8 (confirm or change each); (2) reply `APPROVED`; (3) after each PR's verdict and proxy `PASS`, tap Merge.

APPROVED by Leo on 2026-11-16 (all eight decisions confirmed with the proxy conditions on issue #81; ENT-009 shared, CONTINUE on 2026-11-16)

## Status

- PR 1 (schema, branch `claude/fs-12-schema`): built, in review. Migration `0006_settings_bundles` (up and down), `SBV`/`SBM` in the ID registry, DATA-MODEL ENT-009 and §2, migration notes, schema lint, `settings-bundles.int.spec.ts`. Guard (b) uses `created_at = now()` (decision 5: `xmin` fails under a savepoint, shown by a test). `apps/api/prisma/schema.prisma` is unchanged: it has no models since FS-09, so there is nothing to regenerate (deviation accepted by Leo). `npm run test:db -w apps/api` 17 suites, 174 tests passed on local PostgreSQL 16. `tools/migrate.int.test.mjs` lists 0006 (accepted scope deviation on #81).
- PR 2 (service, branch `claude/fs-12-service`): built, in review. `BundleRegistry` (empty real list), `BundlesRepository`, `BundleService`, `BUNDLE_ONLY` guard, audit `SETTING_BUNDLE.CREATED`, `bundle.int.spec.ts`. `SettingsService` gained `saveMemberVersion` and `effectiveInTx` (used only by `BundleService`). `npm run test:db -w apps/api` 18 suites, 185 tests passed; lint, typecheck, lint:layers and `npm test` pass.
- PR 3 (stamp, branch `claude/fs-12-stamp`): built, in review. `bundle-stamp.int.spec.ts` (test-double result table), DATA-MODEL §15 stamp contract and ENT-009 service rules, CONFIGURATION CD-38 note. `npm run test:db -w apps/api` 19 suites, 189 tests passed. PR 1 and PR 2 merged (#83, #84); `tools/migrate.int.test.mjs` was added in PR 1 as an accepted deviation.
