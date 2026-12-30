# Plan: fs-40-settingseed

SLICE PLAN: `FS-40-SETTINGSEED`, load the documented default settings on staging and let Admin create and change a value. Issue #251.
SLICE: fix, size M, one PR. Depends on FS-10 and FS-11 (settings versioning), FS-27a (read screen), FS-26 (backup), FS-40-PERMSEED (merged). Blocked by: nothing. Cited: `CLAUDE.md`, `docs/PROJECT-STATE.md`, `docs/PLAN.md` §15, `docs/CONFIGURATION.md`, `docs/DECISIONS.md` (D094, D098 to D102), `docs/STAGING.md`, `docs/API-CONTRACT.md` (`settings.set`), `apps/api/src/settings/`, `apps/api/src/scripts/bootstrap-admin.ts`, `apps/api/src/backup/backup.service.ts`, `apps/web/src/admin/SettingsScreen.tsx`, `db/migrations/0026_permission_matrix_seed.*`.

Plan check: 9 of 9 request items covered

| Request item | Where |
| --- | --- |
| 1. Defaults exist on a real database without a developer shell | T1 |
| 2. Admin can see and edit them (find why the screen is not editable, fix it) | Section "Why Settings cannot be edited", T2, T3 |
| 3. Compare (a) migration, (b) screen only, (c) both; recommend one | Section "Options" |
| 4. Defaults only from `SETTING_DEFINITIONS` and CONFIGURATION (CFG-093 = 14); invent nothing | T1, T4 |
| 5. Idempotent, never overwrites an existing or later Admin value, has a `down`, writes an audit row | T1, T4 |
| 6. Production stays refused (`PRODUCTION_REFUSED`, `R2_ENVS` untouched) | Merge plan, T1 |
| 7. Soft STOP list respected (no new CFG, PERM or RULE id, no changed default, no dependency, no error-mapping change) | Merge plan |
| 8. Status docs in the same PR: PROJECT-STATE, CHANGELOG, PLAN §15, STAGING (what Leo does after the deploy) | T5 |
| 9. Acceptance: `npm ci`, lint, typecheck, `npm test`, `test:db` exit 0; no mode 100755; CI `test` and `e2e` green; no secret; commits start with `FS-40-SETTINGSEED`; staging Take backup (UNVERIFIED here) | Tests, T5 |

## Goal

- **Problem:** on staging only CFG-001 to CFG-003 have rows (bootstrap). CFG-062.photos_per_finding, CFG-062.max_file_size_mb, CFG-093, CFG-105 and CFG-108 show "Not set". A missing row fails closed by design (CONFIGURATION R7), so Admin "Take backup" gives CONFIG_MISSING (CFG-093), and uploads, delegations and working-day counts would fail the same way.
- **Why Settings cannot be edited (found in the code, confirmed by Leo's screenshot):** it is not a permission problem. `SettingsScreen.tsx` is read only (note "Editing a setting is not available yet") and has no form. The API has `GET /api/v1/settings` and `GET /api/v1/settings/:key` only (`settings-read.controller.ts`); there is no write route, although `SettingsService.save` (versioned, validated by the registry rule, audited `SETTING.CHANGED`) and the contract row `settings.set` (PERM-112) already exist. The list shows every registry key, so a key without a row is shown as "Not set" but cannot be created.
- **Options:**

| Option | Fixes Take backup now, no shell | Fixes "cannot edit" | Verdict |
| --- | --- | --- | --- |
| (a) SQL migration inserting the documented defaults | Yes, at the next deploy | No | Not enough alone |
| (b) Settings screen and write route only | No: Leo must type five values by hand on a phone, and any other env or the first production database repeats it | Yes | Rejected alone |
| (c) Both | Yes | Yes | **Recommended** |

  Reasons for (c): the migration is the same data-only pattern as 0026 (runs at API start, no shell, same file for production when B1 is lifted); the edit path is what Leo asked for and is needed anyway to change 14 later. The write route reuses `SettingsService.save`, so no new rule is invented.
- **Scope of (a):** migration `0027_settings_default_seed` inserts, for every registry key that has no row at all, one version with the default of `SETTING_DEFINITIONS` (same text as CONFIGURATION): CFG-108 `[1,2,3,4,5]`, CFG-062.photos_per_finding `5`, CFG-062.max_file_size_mb `10`, CFG-105 `30`, CFG-093 `14`. CFG-001 to CFG-003 are in the same list; they are skipped wherever a row exists (staging). `effective_from` is the fixed date 2026-12-12 (as 0026), so an Admin edit dated today or later supersedes it. A key with any existing row is skipped, so an existing or later value is never overwritten. Ids `SET-nnnnnn` and `AUD-nnnnnn` come from `id_counters` in the same transaction (the 0026 pattern); one audit row `SETTINGS.SEEDED` (system actor). Down: `settings` is insert-only, so the down disables its guard trigger inside its own transaction and deletes the seed rows that nothing supersedes (same note as 0026: development and tests only).
- **Scope of the edit path:** `PUT /api/v1/settings/:key` (the contract's `settings.set`), PERM-112 (Admin only, scope all, same guard check as the read routes), body `{value, effective_from, supersedes_id, reason?}`, answered with the saved version in the envelope; unknown fields give VALIDATION; a stale head gives CONFLICT (existing `SettingsService` behaviour). The Settings screen gets an Edit action per row with a form (value, effective date defaulting to today, optional reason) and a "Set value" form for a key that is "Not set". The "view only" note is removed.
- **Users:** Leo on a tablet or phone; the form is mobile first (touch targets, no horizontal scroll at 375 px).
- **Out of scope:** FS-40-B1, secrets, accounts, real personal data, deploy, matrix change, new CFG, PERM or RULE id, any changed default.
- **Risks:** configuration and schema (data only), so Risk: high. A wrong default would change behaviour; mitigation: rows generated from `SETTING_DEFINITIONS` and compared to it by a test. The write route widens what Admin can do: it reuses PERM-112 and the existing rules, and every save is audited.

## Tasks

All tasks: agent Code, in this order, one commit each (message starts `FS-40-SETTINGSEED`, cites PERM-112 where relevant), tests first where possible.

1. **T1 Seed migration.** Files: `db/migrations/0027_settings_default_seed.up.sql`, `.down.sql`, `tools/gen-settings-seed.mjs` (generator; reads the registry defaults), `db/migrations/README.md`. Check: applies on a database with no settings rows, a second `up` inserts nothing, existing rows are untouched, one audit row.
2. **T2 Write route.** Files: `apps/api/src/settings/settings-write.controller.ts` (new), `settings.module.ts`, a request-body check in the same folder. Check: PERM-112 only; Admin saves; Officer, Supervisor, Manager and Senior are refused; unknown key, bad value (registry rule), back-dated or stale `supersedes_id` give VALIDATION or CONFLICT; audit row `SETTING.CHANGED` in the same transaction.
3. **T3 Settings screen.** Files: `apps/web/src/admin/SettingsScreen.tsx`, `client.ts`, `screens.test.tsx`, and a new form file in the same folder. Check: edit and set-value forms at 1280, 768 and 375 px with screenshots; errors and CONFLICT shown in plain English; the list reloads after a save.
4. **T4 Tests.** Files: `apps/api/src/settings/settings-seed-migration.int.spec.ts`, `settings-write.http.int.spec.ts` (new). Check: every seeded value equals `SETTING_DEFINITIONS`; a key with a later Admin value is never overwritten after a re-run; after the seed `BackupService` reads CFG-093 = 14; existing settings and backup specs still pass.
5. **T5 Docs and final run.** Files: `docs/PROJECT-STATE.md` (Slice status row, paragraph, "Recently merged", "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` §15, `docs/STAGING.md` (after the staging deploy Leo opens Admin, Settings and checks that no row says "Not set", then Backups, Take backup; no computer needed), `docs/API-CONTRACT.md` (`settings.set` route row), `docs/CONFIGURATION.md` (status note that defaults are seeded), this plan (Status). Check: `npm ci`, lint, typecheck, `npm test`, `npm run test:db` exit 0; no mode 100755; no secret.

Model plan: build opus (permissions, migration and a write route); review opus (risk high, hard stop on `db/migrations/`); fix sonnet, opus on a second attempt

## Tests

- **What and tooling:** `test:db` integration tests (Postgres service) for the migration and the write route; web component tests with Playwright screenshots at 1280, 768 and 375 px; existing settings, backup, matrix and guard specs.
- **"Tests pass" means:** `npm ci`, lint, typecheck, `npm test` and `npm run test:db` exit 0 on the exact head; CI `test` and `e2e` green; no file mode 100755 added; a search of the diff finds no secret or real value; every commit starts with `FS-40-SETTINGSEED`.
- **Cannot run in a cloud session:** the real staging database and Leo's Take backup check (UNVERIFIED until the staging deploy). If the session has no Postgres, the result says so and CI carries it.

## Merge plan

- Branch `claude/fs-40-settingseed` from updated `main`; one PR. Merge method: merge commit, not squash. Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, and Opus audit `PASS` before Leo's own Merge tap. Risk is high, so Code does not merge.
- Needs a separate OK (asked by this plan): a data-only migration, and a new write route for settings (security impact, Admin only, contract already lists `settings.set`). Soft STOP, park `needs-leo`: a new CFG, PERM or RULE id, a changed default, a new dependency, a change of the global error mapping, lifting `PRODUCTION_REFUSED` or `R2_ENVS`.
- Release policy: no deploy.
- Commits: for example `FS-40-SETTINGSEED T1: settings default seed migration`.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-40-settingseed.md, db/migrations/, tools/gen-settings-seed.mjs, apps/api/src/settings/, apps/web/src/admin/, docs/screenshots/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/STAGING.md, docs/API-CONTRACT.md, docs/CONFIGURATION.md

## Readiness

| Item | Status |
| --- | --- |
| Settings versioning and registry (FS-10, FS-11), read routes (FS-27a), PERM-112 in matrix (0026) | READY |
| Migrations run at API start on staging (`docs/STAGING.md`) | READY |
| Postgres for `test:db` and Playwright in this cloud session | UNVERIFIED (CI has them) |
| Audit row written from a migration | READY (same pattern as 0026) |
| New dependency, new CFG, PERM or RULE id, B1, secrets | NOT REQUIRED |
| Staging result (Take backup succeeds) | NEEDS SETUP (Leo, after the staging deploy); UNVERIFIED |

Questions for Leo (recommended answer first):
1. Approve option (c), both the seed and the edit path, in one PR? Recommended: yes. The alternative is two PRs (seed first, edit path second), which gets Take backup working sooner but costs a second Merge tap.
2. May the same seed file also load the defaults on the first production database (B1 stays closed)? Recommended: yes.

Owner checklist: reply `APPROVED` to build (Risk: high, so you merge it yourself). After the staging deploy, open Settings and Backups on your tablet; no computer is needed.

## Status

APPROVED by Leo on 2026-12-30 (issue #251, option c, one PR, same seed file for the first production database). Scope widened by Leo's CONTINUE on issue #251 to nine existing test files (test-only: `tools/migrate.int.test.mjs`, `apps/api/src/backup/backup.int.spec.ts`, `restore-drill.int.spec.ts`, `database/settings-lookups-holidays.int.spec.ts`, `delegations/delegations.int.spec.ts`, `files/files.http.int.spec.ts`, `scripts/bootstrap-admin.int.spec.ts`, `working-days/working-day.service.int.spec.ts`, `authz/perm-registry.spec.ts`); the read route spec `settings/settings-lookups-holidays-read.http.int.spec.ts` needed the same change and lies inside `apps/api/src/settings/`. Also added: `apps/web/e2e/settings-edit.e2e.ts` (inside `apps/web`, under the Settings screen work, for the screenshots).

- T1 done: migration 0027 and generator. T2 done: `PUT /api/v1/settings/:key`. T3 done: Edit and Set value form, screenshots in `docs/screenshots/fs-40-settingseed-{375,768,1280}.png`. T4 done: seed migration spec, write route spec, form tests. T5 done: status documents.
- Tests run in the cloud session (local Postgres 16): `npm run test:db` (tools and API), API unit tests, web `vitest`, the new Playwright spec in Chromium. Results are in the PR result. Not run here: the staging database and Leo's Take backup (UNVERIFIED).
