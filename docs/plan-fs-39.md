# Plan: fs-39

Task ID for commits: `FS-39` (every commit, the plan commit included). Issue #232. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-38 merged, cd38ea3). Phase 1 is this plan only; no code is changed. The request names `docs/plan-fs-36.md` as the plan file; that file is the FS-36 plan and stays untouched, so this plan is `docs/plan-fs-39.md`. SYNTHETIC DATA ONLY (D096, D097): no real name, number or list anywhere.

## Goal

- Problem: the APIs for persons (FS-34), employees (FS-35), deactivation workflows (FS-36), the TDD team import (FS-37), the HR masterlist import (FS-38) and the import framework (FS-31) are merged, but the web has no People screen (`#/people` is a placeholder). FS-39 adds the web part only, on the existing shell, API client, components, tokens and test setup, with no second pattern.
- Users: System Admin on every screen. Manager and Senior hold PERM-061 and may read persons and employees only; they see no write action. Officer and Supervisor cannot read persons (PERM-061 is denied to them; PLAN section 15 item 19(a)) and see nothing here until a later PERMISSIONS slice. Responsive: phone (mobile first), tablet, desktop.
- Scope (request items):
  1. Employee list (search, filter, paging) and employee profile (person, employment, assignments, status), on the existing `employees` and `persons` routes.
  2. Match prompts (D006) on person create: show the possible duplicates, open the existing person, or confirm "not a duplicate" with a reason; merge by confirmation on the existing merge route (preview, then confirm).
  3. Deactivation request, withdraw and Admin decision (WF-008, WF-012) for employees and TDD users on the existing `deactivations` and `approvals` routes; self-approval is never offered.
  4. HR import review: upload of a synthetic CSV for the TDD team (`tdd_team`) and the HR masterlist (`hr_employee`), the dry run, the review report (accepted, rejected with reason, possible duplicates), the reconciliation block with the source checksum, commit and reject, on the existing imports routes; the temporary passwords of a TDD team commit are shown once and never again.
  5. Three widths, keyboard and screen-reader basics, no horizontal scroll at 375 px.
  6. Personal fields (mobile, birth date, HR number) are shown only as the API returns them; the web never hides data as the only control; no personal data in logs, URLs, local storage or session storage.
  7. Web tests on clearly fake values only ("Test Person 001", "TEST-0001", mobiles in the 0900 placeholder range).
  8. Status documents in the same PR as each change.
  9. Out of scope: any API change beyond what is listed under Leo decides (L(f)), any new PERM id or PERMISSIONS change, any new dependency, any global error mapping change, field-level visibility rules in the API, real personal data.
- Success: each request item has a named passing test; screens checked at 1280, 768 and 375 px with committed screenshots; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0 on the exact head; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks (Risk: high): personal data on screen, permissions-dependent views, and a one-time temporary password display. The API stays the only authority: a hidden button is only a convenience. Temporary passwords are held in component state for that one response only: never in a URL, storage, log, error text or test snapshot of a real value. Known API facts that shape the screens: the employees and persons list routes take only `include_inactive`, `page_size` (1 to 50) and `cursor` (no search); an employee row carries no name (the name is on the person); there is no route that lists an employee's status history; the person edit route runs no duplicate check (PLAN section 15 item 19(f)); the duplicate hit on create answers CONFLICT with a fixed message and the matches come from `POST /persons/duplicate-check` (item 19(b)).
- Effort: L, three PRs, one at a time, no stacked PRs, each from updated `main` after the previous PR merges: **PR 1 (shell, list and profile)** T1 to T3; **PR 2 (match prompts and deactivation)** T4 to T6; **PR 3 (import review and closure)** T7 to T9.

### Leo decides (nothing is built before APPROVED)

- **L(a). Screens and navigation placement.** Option A (pick): reuse the existing Administration nav item `people` (MOD-002, `#/people`), which becomes a People screen with three tabs: Employees (list and profile), Deactivations, and Imports links; the HR import review stays on the existing Imports screen (`#/imports`, PERM-044), extended with the two kinds. The item carries `PERM-061` (the read id the routes use). No new nav group. Option B: one nav item per screen (more items, more nav tests). Option C: a new top-level People group. A needs no new PERM id and no new dependency.
- **L(b). Which roles see which screens.** Option A (pick): existing permissions only. Employees list and profile: any role holding PERM-061 (Manager, Senior, Admin). Create, edit, merge, deactivation request, withdraw and decide: shown only when `/auth/me` capabilities hold PERM-110, PERM-114 or PERM-115 (Admin); the API refuses everyone else anyway. Deactivation inbox: PERM-100 holders see the list the API returns. Imports: PERM-044 as today, and the API refuses `tdd_team` and `hr_employee` batches to every role except System Admin. Officer and Supervisor see no People item. Option B: show the item to all and a denied page (rejected: it would invite a denied attempt).
- **L(c). Field-level visibility now.** Option A (pick): show only what the API returns. Persons and employees routes return mobile and birth date to every PERM-061 role (Manager, Senior, Admin); the web renders those fields as returned and adds no rule of its own, so a later field-level slice (a PERMISSIONS change, Risk: high) changes the API and the screens follow. The profile masks mobile and birth date until the viewer taps "Show" (a convenience against shoulder-surfing, not a control; the value is already in the response). Option B: hide mobile and birth date in the web for Manager and Senior (rejected: the web would invent a visibility rule, and CLAUDE.md says the web is never the only control).
- **L(d). Number of PRs.** Option A (pick): three PRs as in Effort, no stacked PRs. Option B: two PRs (list, profile, matches and deactivation; then import review). Option C: one PR (larger than a reviewer can check at Risk: high).
- **L(e). Search and filter without an API change.** Option A (pick): the list loads pages through the existing cursor (50 per page) and the search box and status filter work on the loaded pages in the browser, with a visible "Load more" and a line saying how many records are loaded. The filter is by name, HR number, status (active, deactivated) and location. No new route, no query parameter. Limit: a search does not reach pages that are not loaded yet; at pilot volume this is acceptable, and server-side search is a later slice. Option B: add a `q` query parameter to the employees and persons list routes (API change; needs Leo's OK and a contract line). Pick A.
- **L(f). The status history on the profile.** There is no route that lists an employee's status history (it is written to the table but no controller reads it). Option A (pick): the profile shows the current status, `date_hired`, `date_separated`, the assignments with their dates (returned by `employees.get`) and the person's approvals (deactivation requests and their decisions from `GET /approvals`), which together show the visible history without an API change. Option B: add one small read-only route `GET /api/v1/employees/:id/status-history` on PERM-061 (the "tiny read helper"; API, service, repository and contract line; no schema change, no new PERM id). Pick A; choose B only if Leo wants the full status history list now.
- **L(g). Name on the employee list.** An employee row has no name. Option A (pick): the list loads employees and persons in step (both on PERM-061) and joins by `person_id` in the browser; a person that is not loaded yet shows the HR number only until it loads. Option B: add the name to the employees list response (API change). Pick A.
- **L(h). Where the match prompt is shown on edit.** Person edit runs no duplicate check (item 19(f), Leo's open decision). Option A (pick): the create form runs the prompt through the existing flow (the CONFLICT then `duplicate-check`); the edit form shows a "Check for duplicates" button that calls `duplicate-check` with the edited values and shows the matches, but does not block the save (the API is unchanged). Option B: block the save on a match (changes the API rule; separate OK).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-39`, one branch per PR (`claude/fs-39-1`, `claude/fs-39-2`, `claude/fs-39-3`, each from updated `main`). The new web code lives in `apps/web/src/people/` and reuses `ScreenFrame`, `useLoad`, `usePaged`, `authApi`/`request`, the nav model and the Tailwind tokens (`docs/design/tokens.md`).

**PR 1 of 3 (shell, list and profile)**

1. **T1 People client and shell (items 1, 5, 6).** `apps/web/src/people/client.ts` (typed calls to `persons`, `employees`; the cursor list; no personal value in an error message), `nav.ts` (`people` gets `PERM-061`, `allScope` as the routes need), `capabilities.ts` (the PERM ids), `Shell.tsx` route to the People screen, nav tests. Check: `nav.test.ts` and `capabilities.test.ts` (an Officer and a Supervisor capability list do not list People; a Manager list does).
2. **T2 Employee list (items 1, 5, 6, 7).** `PeopleScreen.tsx`, `EmployeeList.tsx`: loaded pages, Load more, search box, status filter, location filter, name joined from persons (L(g)), count line, empty and error states, cards on phone and a table from tablet width. Check: unit tests on fake data (search, filter, paging, join, no horizontal scroll class, accessible names, focus and keyboard).
3. **T3 Employee profile (items 1, 5, 6, 7).** `EmployeeProfile.tsx`: person, employment, assignments, status (L(f) A), personal fields as returned and masked until "Show" (L(c) A), no personal value in the URL (the route uses the employee id only). Check: unit tests (masking, Show, role without write actions, not-found state). **e2e and docs for PR 1:** `apps/web/e2e/people.e2e.ts` at 1280, 768 and 375 px with the committed screenshots in `docs/screens/fs-39/`; status documents (FS-39 row "PR 1 of 3 merged", PROJECT-STATE, CHANGELOG, PLAN section 15). Check: `npm run e2e` and the acceptance list.

**PR 2 of 3 (match prompts and deactivation)**, from `main` after PR 1 merges

4. **T4 Person create and edit with match prompts (items 2, 6, 7).** `PersonForm.tsx`, `MatchPrompt.tsx`: create form; on CONFLICT the prompt reads `duplicate-check` and shows each match (names, active flag; never a mobile or birth date, as the contract says), with "Open existing person" and "This is a different person" (a reason, then create with `confirm_not_duplicate`); the edit form with the L(h) button. Check: unit tests for the prompt flow, the reason rule and the field errors.
5. **T5 Merge by confirmation (item 2).** `MergeDialog.tsx`: choose the survivor, call the preview (`{into_id}`), show what moves (`moves: {employee, user}`) and any VALIDATION, then confirm with a reason and both `row_version` values; a stale version shows the current-state conflict text. Check: unit tests (preview, confirm, both-have-employee refusal shown, stale version).
6. **T6 Deactivation screens (item 3, 6, 7).** `DeactivationRequest.tsx`, `DeactivationQueue.tsx`: request for an employee or a TDD user with a reason (5 to 500 characters), the withdraw button for the requester only, and the Admin decision (approve or reject with a remark) on `POST /approvals/:id/decision`; a request on the Admin's own record shows no approve action (the API also refuses it: `BLOCKED_BY_RULE`, `FORBIDDEN`); the API text is shown for any refusal. Check: unit tests (request, withdraw, decide, own-record case shows no approve button, errors). **e2e and docs for PR 2:** `apps/web/e2e/people-actions.e2e.ts` at three widths with screenshots; status documents (row "PR 2 of 3 merged").

**PR 3 of 3 (import review and closure)**, from `main` after PR 2 merges

7. **T7 Import kinds (item 4).** `apps/web/src/imports/client.ts`: add `tdd_team` ("TDD team") to `KIND_OPTIONS` (it is in the kind CHECK; `hr_employee` is already listed), `mayDecideKind` unchanged (Admin only), the `reconciliation` block and the `temporary_passwords` response types. Check: `imports.test.tsx` updated.
8. **T8 Review report, reconciliation and one-time passwords (items 4, 6, 7).** `ImportsScreen.tsx`, `RowTable.tsx`, a new `ReconciliationBlock.tsx` and `TemporaryPasswords.tsx`: the reconciliation counts (source rows, created, matched, unchanged, review, rejected, skipped, pending), the `reconciled` flag and the source SHA-256; possible duplicates and rejected rows with their codes; commit and reject as today; after a `tdd_team` commit the passwords table is shown from the commit response held in component state only, with "I have noted these" to clear it, cleared on navigation, never written to the URL, storage, log or any later read; no password in any error text. Check: unit tests (passwords appear once and are gone after dismiss, after re-render from a fresh read and after navigation; the repeated commit CONFLICT shows no password; the reconciliation counts and hash render; a non-Admin sees no commit button).
9. **T9 e2e, docs, closure (items 5, 8, 9).** `apps/web/e2e/imports.e2e.ts` extended for the two kinds at three widths with screenshots; status documents closed (FS-39 row done, PROJECT-STATE paragraph, Recently merged, Next slices, CHANGELOG, PLAN section 15 with the new open items: client-side search limit, no status-history route, edit duplicate check, field-level visibility). `docs/API-CONTRACT.md` only where a line is needed (only if L(f) B or L(e) B is chosen). Check: the full acceptance list.

Model plan: build sonnet; review opus (risk paths: personal data on screen, permissions-dependent views, one-time password display); fix sonnet, opus on a second attempt

## Tests

- Web unit (vitest, jsdom): the nav and capability rules per role, the list (search, filter, paging, join), the profile (masking), the match prompt, the merge dialog, the deactivation flows, the import review, the reconciliation block and the one-time password display. Playwright Chromium (`npm run e2e`): the People and Imports screens at 1280, 768 and 375 px (no horizontal scroll at 375 px; keyboard path through the list, a form and a dialog; focus visible; labels and roles), screenshots committed under `docs/screens/fs-39/` and cited in the review. API integration tests (`npm run test:db`) are unchanged unless L(f) B or L(e) B is chosen. Synthetic data only; no real name, number or list in code, tests, fixtures or screenshots.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0 on the exact head, no file mode 100755 added, CI `test` and `e2e` green on the exact head. Every fix re-runs all of them and the PR body states the real results. Nothing needs an external account, secret or paid service.

## Merge plan

- Branch per PR as in Tasks; merge method: merge commit (not squash). Conditions per PR: the Lead's APPROVED verdict on the exact head with `Request check: N of N items done`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B), or Leo taps Merge. Code does not merge. One PR at a time, none stacked.
- This is high risk, so Leo's Merge tap or the Proxy merge applies.
- Release policy: no deploy.
- Commits: `FS-39 T1: People client and shell`, and so on.

Risk: high
CI required: yes
Files in scope: apps/web/src/people/, apps/web/src/imports/, apps/web/src/shell/, apps/web/e2e/, docs/screens/fs-39/, docs/plan-fs-39.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Employee list (search, filter, paging) and profile | T1, T2, T3 |
| 2. Match prompts and merge by confirmation | T4, T5 |
| 3. Deactivation request, withdraw, Admin decision, no self-approval shown | T6 |
| 4. HR import review: TDD team and HR masterlist upload, dry run, report, reconciliation, commit and reject, one-time passwords | T7, T8 |
| 5. Three widths, keyboard and screen reader, no horizontal scroll at phone width | T2, T3, T4, T6, T8, T9 |
| 6. Personal fields only as the API returns; no personal data in logs, URLs or storage | T1, T3, T4, T6, T8 |
| 7. Tests on clearly fake synthetic values | T2, T3, T4, T6, T8 |
| 8. Status documents in each PR | T3, T6, T9 |
| 9. Out of scope respected (no API change beyond a listed helper, no PERM id, no dependency, no error mapping change) | Goal; Files in scope; L(e), L(f) picks need no API change |
| Leo decides (a) screens and placement, (b) roles, (c) field visibility, (d) number of PRs | L(a), L(b), L(c), L(d) |
| BLOCKED triggers (PERM id, API or schema change not approved, dependency, secret, error mapping, real data) | none needed with the picks; L(e) B and L(f) B would need a separate OK |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| Persons, employees, deactivations, approvals and imports APIs | READY | merged (PLAN section 6 FS-31, FS-34 to FS-38; PROJECT-STATE) | |
| Web shell, API client, nav, Imports screen, e2e setup | READY | `apps/web/src/shell/`, `apps/web/src/imports/`, `apps/web/e2e/` | |
| Employee status-history list route | NOT REQUIRED | no route exists | L(f) A shows the visible history without it |
| Server-side search on the list routes | NOT REQUIRED | list routes take no query | L(e) A filters loaded pages |
| New dependency, secret, account, cost, PERM id | NOT REQUIRED | none planned | BLOCKED if one turns out to be needed |
| Real personal data | NOT REQUIRED | refused until FS-40 and the follow-ups | synthetic only |
| Browser tests (Playwright Chromium) | READY | existing `apps/web/e2e/` and CI `e2e` | |

Owner checklist: reply `APPROVED` to take every pick (L(a) A, L(b) A, L(c) A, L(d) A, L(e) A, L(f) A, L(g) A, L(h) A), or `REVISE:` with the letters you change.

APPROVED by Leo (via the owner proxy) on 2026-12-27, all picks A.

## Status

- PR 1 of 3 (T1 to T3): built. Tests: `npm run test --workspace @tdms/web` and `npx playwright test e2e/people.e2e.ts --project=chromium` pass. Decision: the list becomes a table from 1024 px (cards below) so that tablet width needs no sideways scroll. The open profile is held by id in state, not in the URL.
- Round 1 review fixes (PR 1): persons now load until every loaded employee is joined, and Load more is offered while either cursor remains; a persons failure is shown with a retry; locations and positions follow the cursor and include inactive rows; the People item needs the `all` scope (`allScope`); the profile separates loading, error and retry for the person; focus moves to the profile heading on open and returns to the opened row on Back (e2e by keyboard); unused `hasWriteAction` removed.
- **Declared deviation:** the person's deactivation approvals from `GET /approvals` (L(f) A, part) move from PR 1 to PR 2 (T6), where the approvals client and the deactivation screens are built. PR 1 shows the current status, dates and assignments only.
- PR 2 and PR 3: not started.
