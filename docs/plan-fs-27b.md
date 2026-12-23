# Plan: fs-27b

Task ID for commits: `FS-27b` (every commit, the plan commit included). Issue #197. Repo confirmed: lheiiyy/tdms, started from updated `main` (f1fa990; FS-27a merged, FS-04b merged). This is the web slice of FS-27; the API (FS-27a) is not changed. Items marked **Leo decides** need Leo's separate OK; each has a recommended option.

## Goal

- Problem: the web shell still uses mock navigation (`apps/web/src/shell/nav.ts`, `PlaceholderPage`). FS-27a now returns `capabilities` (`[{perm, scope}]`), `scope`, `flags` and `acting_as` on sign-in and `/auth/me`, and read routes for users, settings, lookups, holidays, audit and the matrix exist. FS-27b builds the Admin screens on them, with no new route, PERM id, schema change or dependency.
- Users: System Admin (all screens). Other roles see only what the capability list allows: Manager and Senior see Lookups and Holidays (PERM-061 view cells for Officer and Supervisor are denied by the matrix, PLAN section 15 item 14); Settings is hidden for Supervisor, Manager and Senior (AMB-07 default, FS-27a L2 A; recorded in PLAN section 15). No role other than Admin edits anything.
- Scope (request items):
  1. **Navigation from capabilities.** The shell shows an item only when `/me` capabilities hold the PERM id mapped to it (`PERM-110` Users, `PERM-112` Settings, `PERM-113` Audit, `PERM-118` Permission matrix, `PERM-061` Lookups and Holidays); the mock-only groups stay as they are (placeholders, no capability yet). No role name is read anywhere. A direct hash path to a hidden screen shows the permission-denied state, and the API still denies the call.
  2. **Acting-as banner** on every screen while `acting_as` is present: role, delegator and end date (plain English). The FS-27a Lead NIT is handled: the delegation rule in `capabilities-rules.ts` (`inForce`, the copied `DELEGABLE` list) is replaced by the one rule in `packages/shared/src/delegation-rules.ts` (`derivedState`, `DELEGABLE_ROLES`), with the existing `actingAs` tests unchanged and green, so the API answer does not change. The web renders the server's `acting_as` block and does not decide a delegation itself.
  3. **Screens, existing routes only, read only where no write route exists:** Users (list with cursor paging, detail; no create or deactivate until FS-21), Audit viewer (`GET /audit`, cursor paging, filters user, entity, record, action, from, to), Settings (definitions, value in force, effective date, reason and version history as `GET /settings` and `/settings/:key` return them; view only because no settings write route exists, so "edit per capability" is shown as not available and recorded in PLAN section 15), Lookups, Holidays, Permission matrix viewer (read only, `GET /admin/permission-matrix`; the editor is a later slice).
  4. **States on every screen:** loading, empty, error (failure envelope through the existing client; text from the code, never the server message) and permission-denied. No personal data in logs or storage; the web never shows or keeps a password hash, token or e-mail (the API sends none).
  5. **Tests:** unit and component tests for navigation filtering, the banner and each screen state; the Playwright e2e extended for sign-in then each screen at 360, 768 and 1280 px (API mocked at `/api/v1/*` on the dev server, as the existing e2e does); the "hidden action is also denied by the API" proof reuses the FS-27a API integration tests (named in the PR; not duplicated).
  6. **Status documents in the same PR:** FS-27 row in the Slice status table, PROJECT-STATE paragraph, In review and Recently merged lines (FS-04b PR #196 and FS-27a PR #194 added to Recently merged: the second FS-27a Lead NIT), `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 (Supervisor and Settings; Manager and Senior hidden from Settings; no settings edit until a write route exists; users create and deactivate deferred to FS-21), API-CONTRACT only if a wording line is needed.
- Out of scope: any new API route, PERM id, schema, dependency, secret or error-mapping change; authz, auth and migrations (not touched); settings, lookup, holiday or user writes; the matrix editor; the Dashboard and other module screens; deploy.
- Success: every request item has a named passing test; every acceptance command exits 0; CI `test` and `e2e` green on the exact head.
- Risks: a UI that hides more or less than the API allows (tested against the same capability data, and the API stays the authority); the audit viewer is `all` scope only (PERM-113), so a narrower scope is shown as permission-denied; the shared-rule refactor touches API-used code (kept behaviour-neutral, the existing tests are the guard); diff size (split below).
- Effort: L. Two PRs, no stacked PRs: **PR 1** shell, capability navigation, banner and the shared-rule NIT (T1 to T3); **PR 2** the screens, e2e and status closure (T4 to T6). PR 2 branches from `main` after Leo merges PR 1.

### Leo decides

- **L1. Two PRs or one.** Recommended (A): two PRs as above (smaller review). Option B: one PR of about 30 files.
- **L2. Capability to nav mapping.** Recommended (A): the five ids above, Users on PERM-110, Settings on PERM-112, Audit on PERM-113, Matrix on PERM-118, Lookups and Holidays on PERM-061, all from the capability list only. Option B: show Lookups and Holidays to every role and let the API deny (rejected: contradicts "not shown").
- **L3. Settings "edit".** No write route exists, so Settings is view only (recommended A). Option B: wait for a settings write route in its own slice.

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-27b`, on branch `claude/fs-27b` (PR 2 on a new branch from updated `main`).

1. **T1 Capability data and nav (item 1).** `apps/web/src/auth/client.ts` types for `capabilities`, `scope`, `flags`, `acting_as`; `apps/web/src/shell/nav.ts` and shell files filter items by PERM id; a pure `canSee(capabilities, perm)` helper. Check: nav unit tests (the real capability list of Admin, Manager and Senior, and the empty lists of Supervisor and Officer, unknown perm), hash route to a hidden screen gives permission-denied.
2. **T2 Acting-as banner and shared NIT (item 2).** `apps/web/src/shell/ActingBanner.tsx`; `packages/shared/src/capabilities-rules.ts` reuses `delegation-rules.ts`. Check: banner component tests (none, active, text, phone width), existing `actingAs` tests unchanged and green, `npm run lint:layers` exit 0. Ends PR 1 (status rows "PR 1 of 2").
3. **T3 PR 1 status documents.** The FS-27 row, PROJECT-STATE, CHANGELOG, FS-04b and FS-27a lines. Check: `npm test` exit 0.
4. **T4 Screens: Users, Audit viewer, Matrix viewer (item 3).** `apps/web/src/admin/` with a shared state component (loading, empty, error, denied) and a small paging helper, no new dependency. Check: component tests per screen and state.
5. **T5 Screens: Settings, Lookups, Holidays (item 3).** Same folder. Check: component tests per screen and state; Settings shows history, no edit control.
6. **T6 e2e, docs, closure (items 4 to 6).** `apps/web/e2e/admin.e2e.ts` at three widths, screenshots only where the repo already commits them; status documents closed; PLAN section 15. Check: `npm run e2e` and the full acceptance list exit 0.

Model plan: build sonnet; review sonnet (web only, existing routes; opus if the diff touches authz-related files); fix sonnet, opus on a second attempt

## Tests

- Unit and component (`apps/web`, vitest): nav filtering, `canSee`, banner, each screen in the four states, paging, filter forms. Unit (`packages/shared`): the existing `actingAs` tests after the refactor.
- e2e (`apps/web/e2e`, Playwright, CI `e2e`): sign-in then each screen at 360, 768 and 1280 px, with a role that lacks a screen. Hidden-action denial by the API: reuse the FS-27a integration tests (`npm run test:db`).
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-27b`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit, then the merge under Rules v2 (Leo's option B, 2026-12-21). One PR at a time; PR 2 only after PR 1 is merged. Code does not merge.
- Release policy: no deploy.
- Commits: `FS-27b T1: capability navigation`, and so on.

Risk: normal
CI required: yes
Files in scope: apps/web/src/, apps/web/e2e/, packages/shared/src/capabilities-rules.ts, packages/shared/src/capabilities-rules.test.ts, docs/plan-fs-27b.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md, docs/screens/

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Navigation from `/me` capabilities, not roles | T1, L2 |
| 2. Acting-as banner (delegator, end date); reuse `delegation-rules.ts` (NIT) | T2 |
| 3. Screens: Users, Audit viewer, Settings, Lookups, Holidays, Matrix viewer, existing routes only, read only where no write route | T4, T5, L3 |
| 4. Loading, empty, error, denied states; envelope errors; no personal data in logs | T4, T5 |
| 5. Unit and component tests; e2e at three widths; API denial reused | T1 to T6, Tests |
| 6. Status documents, FS-04b added to Recently merged, PLAN section 15 | T3, T6 |
| 7. Constraints: no new route, PERM id, schema, dependency, secret, error mapping; authz, auth, migrations untouched | Scope, Out of scope |
| 8. Acceptance commands, no 100755, CI green, `FS-27b` commits, at most two PRs | Tests, Merge plan, L1 |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-27a API routes and `/me` capabilities | READY | PR #194 merged, f1fa990 | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| New route, PERM id, schema, dependency | NOT REQUIRED | request forbids them | BLOCKED if found needed |
| Secrets, accounts, hosting, costs | NOT REQUIRED | web only | |

Owner checklist: reply `APPROVED` to take every recommended option (L1 A, L2 A, L3 A).

APPROVED by Leo on 2026-12-21

## Status

- PR 1 of 2 (T1 to T3) built: capability navigation, permission-denied state, acting-as banner, shared-rule NIT. `npm ci`, lint, typecheck, `npm test` exit 0 locally. `npm run test:db` runs in CI (no database in this run); the shared change is behaviour-neutral and the `actingAs` tests are unchanged.
- PR 2 (T4 to T6) built on `claude/fs-27b-2` from `main` aafaf4b: screens (T4, T5), session hardening and access refresh (carry-in items 1 to 4), scope denial for PERM-113 and the other `all`-scope screens (item 5), e2e (T6). The stale-session limitation of PR 1 is closed by the focus and 403 refresh. Settings Edit is shown as not available (L3 A); recorded in PLAN section 15 item 14(f).
- Review round 1 fixes: the e2e fixture now returns the Admin capability list (23 nav links, 24 More-sheet targets); capability tests cover Senior, Supervisor and Officer lists; stale status lines corrected. Known limitation: capabilities and `acting_as` load at sign-in or page load only, so the banner and navigation can go stale while a tab stays open after a delegation ends. The API still denies, so access is not widened. A refresh on focus or after a 403 is a PR 2 item.
- PR 2 review round 1 fixes: the audit date filters are sent as UTC bounds of whole days in Philippine time, with a message per wrong filter; an access refresh replaces the whole session when the person or the forced password change differs, and a reply of an earlier session is dropped; detail, history and items panels take the focus and scroll into view; the panels have a retry button and a denied state; a 403 on Load more refreshes the access. New `e2e/admin-actions.e2e.ts` covers the buttons and the refresh. Web unit and component tests 297 passed; Playwright e2e on Chromium 148 passed (WebKit runs in CI); lint, typecheck and lint:layers exit 0.
