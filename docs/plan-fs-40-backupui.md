# Plan: fs-40-backupui

SLICE PLAN: `FS-40-BACKUPUI`, the Admin "Backups" screen. Issue #247.
SLICE: feature, size S, one PR, web only. Depends on FS-26 (routes `admin.backup.take` and `admin.backup.list`, PERM-114) and FS-40-FILESTORE (merged). Blocked by: nothing. Cited: `docs/API-CONTRACT.md` FS-26 routes; `docs/PLAN.md` §15 items 10 and 13; `docs/STAGING.md` (R2 trial).

Plan check: 8 of 8 request items covered

| Request item | Task |
| --- | --- |
| 1. "Take backup" button: disabled and progress while running; success shows backup id and time only; error shows the envelope code only | T2 |
| 2. List (id, created time, trigger, rows, size); empty and error states; refresh after a take | T1, T2 |
| 3. Admin-only visibility like other Admin screens; the server stays the gate | T3 |
| 4. Never show an endpoint, bucket, key or store setting; synthetic data only | T2, T4 |
| 5. Calls through `apps/web/src/admin/client.ts` (CSRF header, credentials, envelope) and the pattern of the other admin screens | T1, T3 |
| 6. Component tests (button success, error code, double-tap; list rows, empty, error; Admin-only visibility); e2e only if cheap | T4 |
| 7. Status docs in the same PR (PROJECT-STATE, CHANGELOG, PLAN §15); out of scope respected | T5 |
| 8. Acceptance: `npm ci`, lint, typecheck, `npm test` exit 0; no mode 100755; CI `test` and `e2e` green; no secret; commits start with `FS-40-BACKUPUI`; works at 360 px | Tests, T2 |

## 1. Business plan (Goal)

- **Problem:** the Admin can take and list backups only by API call. Leo's R2 staging trial (`docs/STAGING.md`) needs a tablet-friendly screen.
- **Users:** the Admin on desktop, tablet and phone (mobile first, 44 px targets).
- **Value:** the staging trial can be run and seen without a tool.
- **Scope:** request items 1 to 8. Web only, on the existing routes.
- **Out of scope:** any API change, restore, delete or download of a backup, R2 settings, secrets, accounts, real personal data, deploy.
- **Success metrics:** the screen takes a backup and lists it at 360 px; no store detail is shown; the tests below pass.
- **Risks and rollback:** a wrong show or hide only affects the menu, since the API refuses a non-Admin (PERM-114). Rollback: revert the PR; no data or schema change.
- **Effort estimate:** S, 5 tasks, one PR, 2 new files.

**Soft STOP check (none triggered):** no new PERM id (PERM-114 exists and is already used by the API), no new capability key (the existing capability list already carries it), no schema or migration, no new dependency, no change to the error mapping, nothing in `apps/api`. If any appears, Code stops with `BLOCKED` and parks `needs-leo`.

## 2. Architecture

- **Components** (all `apps/web`): `admin/BackupsScreen.tsx` (new; button, confirmation, list), calls in `admin/client.ts` (`listBackups`, `takeBackup` through the FS-16 `request`, so CSRF header, credentials and the envelope come for free), `admin/screens.tsx` (one case `backups`), `shell/nav.ts` (one Administration item `backups`, `PERM.backups`) and `shell/capabilities.ts` (`backups: 'PERM-114'`).
- **Data flow:** screen -> `client.ts` -> `GET|POST /api/v1/admin/backups` -> envelope. The list uses `useLoad`; after a take the screen reloads it.
- **Display:** a take shows the backup id and `created_at`. The list shows backup id, created time, trigger, rows and size (`data_bytes`) as the list already returns them; a row with `valid: false` is marked. Failures show the code text through `FailedState` and `messageForError`, never the server message.
- **Double-tap:** a ref flag blocks a second call while one is running, and the button is disabled with a progress text.
- **Visibility:** nav item uses PERM-114, like the other Admin items; the screen also shows the denied state on a 403.
- **Schema, migration, PERM, routes:** none.

## 3. Task breakdown (Tasks)

All tasks: agent Code, in this order, one commit each, tests first where pure.

1. **T1 Client calls.** Files: `apps/web/src/admin/client.ts`. Check: types match the contract (`{backup_id, created_at, trigger, schema_version, tables, rows, data_bytes, data_sha256}` and `{backups: [{backup_id, valid, summary}]}`); typecheck passes.
2. **T2 Screen.** Files: `apps/web/src/admin/BackupsScreen.tsx` (new). Check: matches request items 1, 2, 4; 44 px targets; no horizontal scroll at 360 px.
3. **T3 Navigation and visibility.** Files: `apps/web/src/admin/screens.tsx`, `apps/web/src/shell/nav.ts`, `apps/web/src/shell/capabilities.ts`, `apps/web/src/shell/nav.test.ts`. Check: item visible only with PERM-114.
4. **T4 Tests.** Files: `apps/web/src/admin/BackupsScreen.test.tsx` (new), `apps/web/e2e/admin.e2e.ts` (one table row only if the existing mock pattern makes it cheap). Check: button success, error code, double-tap blocked; list rows, empty, error; hidden without PERM-114; no text with an endpoint, bucket or key.
5. **T5 Docs and final run.** Files: `docs/PROJECT-STATE.md` (FS-40 row, paragraph, "Recently merged", "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (items 10 and 13: the screen is built; account, bucket, key and real run stay open), `docs/plan-fs-40-backupui.md` (Status). Check: `npm ci`, lint, typecheck, `npm test` exit 0; no mode 100755; no secret.

Model plan: build sonnet; review sonnet (score 1, ordinary web change); fix sonnet, opus on a second attempt

## 4. Test plan (Tests)

- **What and tooling:** Vitest component tests in `apps/web`; Playwright e2e only as noted in T4. `npm test` runs them.
- **"Tests pass" means:** `npm ci`, lint, typecheck and `npm test` exit 0 on the exact head; CI `test` and `e2e` green; no file mode 100755 added; a search of the diff finds no secret or real value; every commit starts with `FS-40-BACKUPUI`. The 360 px check is a Playwright screenshot in the session, if the browser runs.
- **Cannot run in a cloud session:** a real backup on R2 (Leo's staging trial; UNVERIFIED until then). `test:db` is not needed (no database change).

## 5. Merge plan

- Branch: `claude/fs-40-backupui`, from updated `main`; one PR. Merge method: merge commit, not squash.
- Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI; Risk normal, so Code merges after every `merge` gate and the D083 lines.
- Commits: for example `FS-40-BACKUPUI T2: Backups screen`.
- Needs a separate OK: none expected.
- Release policy: no deploy.

Risk: normal
CI required: yes
Files in scope: docs/plan-fs-40-backupui.md, apps/web/src/admin/, apps/web/src/shell/nav.ts, apps/web/src/shell/nav.test.ts, apps/web/src/shell/capabilities.ts, apps/web/e2e/admin.e2e.ts, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md

## 6. Readiness

| Item | Status |
| --- | --- |
| Routes `admin.backup.take` and `admin.backup.list` (FS-26), PERM-114 | READY |
| Admin screen pattern (`useLoad`, `ScreenFrame`, `client.ts`) | READY |
| New dependency, schema, permission, API change | NOT REQUIRED |
| Playwright browser for the 360 px check | UNVERIFIED in this session |
| R2 account, bucket and key; behaviour on real R2 | NEEDS SETUP (Leo, STAGING trial); UNVERIFIED |

Owner checklist: reply `APPROVED` to build. The R2 steps stay yours, after the merge (`docs/STAGING.md`). Synthetic data only.

APPROVED by lheiiyy on 2026-12-30

## Status

Built T1 to T4; scope widened by Leo (CONTINUE) to icons.tsx, BottomBar.test.tsx, Rail.test.tsx. lint, typecheck and npm test pass. 360 px and the real R2 run are UNVERIFIED.
