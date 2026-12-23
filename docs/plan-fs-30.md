# Plan: fs-30

Task ID for commits: `FS-30` (every commit, the plan commit included). Issue #200. Repo confirmed: lheiiyy/tdms, started from updated `main` (777f1aa; FS-27b merged, FS-28 and FS-29 merged). Web slice only: no new route, PERM id, schema, dependency, secret or error-mapping change; authz, auth and migrations are not touched. Items marked **Leo decides** need Leo's OK; each has a recommended option.

## Goal

- Problem: the nav item `master-data` is still a placeholder. The API exists (FS-28 brands; FS-29 regions, locations, positions, stations, programs: list, get, create, update with `row_version`, deactivate, reactivate). Reads are session-only; writes need PERM-061 with the `all` scope (the seed gives it to Manager, Senior and Admin). FS-30 builds one list and form pattern and six screens on it. It completes Milestone M2.
- Users: System Admin (and Manager, Senior as the seed allows) create, edit and deactivate. Other roles do not see the item (their `/me` capability list lacks PERM-061); the API still denies any write. Store Head and Area Manager scope filtering of location reads waits for `user_locations` and is not built.
- Scope (request items):
  1. **One reusable pattern, written down.** Master data list (cursor paging and the search or filter the API provides), detail panel (reuse `DetailPanel`), create and edit form with field errors from the failure envelope, deactivate and reactivate with a confirm step, `row_version` conflict handling (reload prompt). Short design note `docs/screens/fs-30/master-data-pattern.md`.
  2. **Six screens on the pattern:** brands, regions, locations, positions, stations, programs, existing routes only. Where an entity has no write route the screen is read-only (none expected; the API list above all have writes).
  3. **Navigation from `/me` capabilities** (`PERM-061`), no role name read; a hidden item opened by hash path shows permission-denied; edit actions shown only with PERM-061 and scope `all`; the API stays the authority.
  4. **States on every screen:** loading, empty, error, permission-denied and conflict; messages from the error code, never the server text; no personal data in logs or storage.
  5. **Three widths** (360, 768, 1280 px); forms usable on a phone (single column, 44 px targets, labels above fields).
  6. **Tests:** unit and component tests for the pattern and each screen state; Playwright e2e for sign-in, a master data list, create or edit, and a role lacking the screen at three widths; hidden-action denial reuses the FS-28 and FS-29 API integration tests (named in the PR, not duplicated).
  7. **Status documents in the same PR:** FS-30 row, PROJECT-STATE paragraph, In review or Recently merged lines, `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 and the M2 line (deferred items recorded), API-CONTRACT only if a wording line is needed. FS-27b follow-ups where files are touched: audit `to` bound `.999999Z` in `apps/web/src/admin/auditFilters.ts`; AuditScreen filter label (User ID vs Employee ID); PR numbers named in docs; Risk lines in PROJECT-STATE for PRs touching `apps/web/src/auth/*`.
- Out of scope: any new API route, PERM id, schema, dependency, secret or error mapping; authz, auth, migrations; Store Head and Area Manager location scope; import screens (FS-31); other module screens; deploy.
- Success: every request item has a named passing test; every acceptance command exits 0 (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all`); no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks: UI hiding more or less than the API allows (tested on the same capability data; API is the authority); six screens in one diff (split below); the capability list has no read or write distinction, see L2.
- Effort: L. Two PRs, no stacked PRs: **PR 1** pattern, design note, nav, brands (T1 to T3); **PR 2** the other five entities, e2e, follow-ups and closure (T4 to T6). PR 2 branches from `main` after the PR 1 merge.

### Leo decides

- **L1. Two PRs or one.** Recommended (A): two PRs as above. Option B: one PR of about 35 files.
- **L2. Who sees master data.** Reads are open to every signed-in role, but the capability list holds PERM-061 only for roles that write (Manager, Senior, Admin). Recommended (A): show the six items only with PERM-061 (same rule as Lookups and Holidays), so Officer and Supervisor see nothing, as the request says. Option B: show read-only screens to every role (needs a read-only capability, which means a PERM or API change, so BLOCKED for this slice).
- **L3. Deactivate reason.** Recommended (A): confirm step only, as the API takes no reason. Option B: add a reason field (needs an API change, BLOCKED).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-30`, on branch `claude/fs-30` (PR 2 on a new branch from updated `main`).

1. **T1 Pattern and client (item 1).** `apps/web/src/masterdata/` (list, form, confirm, conflict, shared state reuse from `admin/`), typed calls in `client.ts` for the six entities, design note under `docs/screens/fs-30/`. Check: component tests per state (loading, empty, error, denied, conflict, validation errors).
2. **T2 Navigation (item 3).** `shell/nav.ts`: six entries under Administration on PERM-061 (`allScope`), hash route denied state. Check: nav tests for Admin, Manager, Senior, Supervisor, Officer, empty list.
3. **T3 Brands screen (item 2).** First screen on the pattern; code immutable after create. Check: screen tests. Ends PR 1 with status rows "PR 1 of 2".
4. **T4 Regions, locations, positions, stations, programs (item 2).** Same folder, one config per entity on the pattern. Check: screen tests per entity.
5. **T5 e2e at three widths (items 5, 6).** `apps/web/e2e/masterdata.e2e.ts`: sign-in, list, create or edit, a role without the screen; screenshots only where the repo already commits them. Check: `npm run e2e`.
6. **T6 Follow-ups and status closure (item 7).** The four FS-27b follow-ups, status documents, PLAN section 15 and M2. Check: the full acceptance list.

Model plan: build sonnet; review sonnet (opus if the diff touches authz-related files); fix sonnet, opus on a second attempt

## Tests

- Unit and component (`apps/web`, vitest): pattern states, form validation mapping, conflict handling, each entity screen, nav filtering. e2e (`apps/web/e2e`, Playwright, CI `e2e`): three widths, role lacking the screen. Hidden-action denial by the API reuses the FS-28 and FS-29 integration tests (`npm run test:db`).
- "Tests pass" means the acceptance commands above exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-30`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit, then the Proxy merges under Rules v2 (Leo's option B, 2026-12-21). One PR at a time. Code does not merge.
- Release policy: no deploy.
- Commits: `FS-30 T1: master data list and form pattern`, and so on.

Risk: normal
CI required: yes
Files in scope: apps/web/src/, apps/web/e2e/, docs/plan-fs-30.md, docs/screens/fs-30/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Reusable list and form pattern and design note | T1 |
| 2. Six screens, existing routes, read-only where no write route | T3, T4 |
| 3. Navigation from capabilities | T2, L2 |
| 4. Loading, empty, error, denied, conflict states; no personal data in logs | T1, T3, T4 |
| 5. Three widths, phone forms | T1, T5 |
| 6. Unit, component and e2e tests; API denial reused | T1 to T5 |
| 7. Status documents, M2, FS-27b follow-ups | T6 |
| 8. Constraints (no route, PERM, schema, dependency, secret, mapping; authz, auth, migrations untouched) | Scope, L2, L3 |
| 9. Acceptance commands, no 100755, CI green, `FS-30` commits, at most two PRs | Tests, Merge plan, L1 |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-28 and FS-29 routes, FS-27 shell and `/me` capabilities | READY | PRs #159, #161, #162, #194, #199 merged | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| New route, PERM id, schema, dependency | NOT REQUIRED | request forbids them | BLOCKED if found needed |
| Secrets, accounts, hosting, costs | NOT REQUIRED | web only | |

Owner checklist: reply `APPROVED` to take every recommended option (L1 A, L2 A, L3 A).

APPROVED by lheiiyy on 2026-12-23 (L1 A, L2 A, L3 A)

## Status

- PR 1 of 2 (T1 to T3) built on `claude/fs-30`: pattern, design note, Brands nav item and screen. `npm test` exit 0; `npm run e2e` Chromium passes (WebKit is not installed in the build session). T4 to T6 follow in PR 2.
- Decision: PR 1 adds the Brands nav item only; the other five items arrive with their screens, so no item opens a placeholder.

- PR 2 of 2 (T4 to T6, PR #202, branch `claude/fs-30-pr2`): five entities, e2e at three widths with screenshots, follow-ups, status documents. `npm test`, lint, typecheck and Chromium e2e pass locally (WebKit is not installed in the build session).
- Deviation (reported, not an API change): plan L3 said the API takes no deactivation reason, but `locations.deactivate` (WF-011) requires one. The location confirm step asks for a reason (an existing request field); the other entities keep the confirm step only.
- Follow-ups: audit `to` bound `.999999Z` not changed (the shared timestamp rule accepts three fraction digits only; PLAN section 15 item 15); the Audit log User ID column added; PR numbers and Risk lines corrected in PROJECT-STATE.
