# Plan: fs-15-exact2

Issue #130. Task ID for commits: `FS-15-EXACT2` (every commit, including this plan commit, starts with it). Follow-up after FS-15-EXACT (merged as 5043956); its own slice, not a ROADMAP row; approved by Leo's delegate on 2026-12-04 (replies to the four open items in the PASS comment of issue #128). Leo's `APPROVED` on this plan is the slice approval. Repo identity checked: lheiiyy/tdms. Start from updated `main`; no open PR overlaps. Status documents Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; no new status file. Web only; no API change.

## Goal

Finish the prototype match: the full 236 px sidebar from 760 px, an `EMP-` prefix inside the Employee ID field, per-field errors on sign-in and change-password, and an honest forgot-password help line.

## Business plan

- Problem: after FS-15-EXACT the tablet still shows an icon rail, the ID field shows a placeholder that looks like a real ID, errors show only in one banner, and there is no word on a forgotten password.
- Users: all staff on phone, tablet and desktop; Leo (owner).
- Value: the user always sees which field to fix and how to get a new password.
- Scope (request items, N = 12 for the D083 `Plan check`):
  1. Full sidebar from 760 px (default); rail only as the collapsed state of the existing toggle.
  2. Update only the conflicting assertions and list each (file:line, before, after) here and in the result.
  3. Re-capture the shell at 768 and 1280 px, light and dark, into `docs/screens/fs-15-exact2/`.
  4. Employee ID: fixed non-editable `EMP-` prefix inside the field box; digits only; numeric keyboard; non-digits removed as typed; a pasted `EMP-000108` loses its prefix; placeholder `000000`; sign-in screen only.
  5. Submit exactly the form the API accepts now (see Architecture, decision 2).
  6. Per-field message under the field named by the API `VALIDATION` `fields`, red border `#b3261e`, `aria-invalid`, `aria-describedby`, focus on the first invalid field (sign-in and change-password).
  7. Client-side checks before sending, each in plain formal English: empty ID, non-digit ID, empty password, new passwords not equal, unmet password rules.
  8. The password rules list shows every unmet rule.
  9. `AUTH_FAILED`, `AUTH_LOCKED`, `SESSION_EXPIRED` and network errors keep the form-level banner; the wording never says which of ID or password was wrong.
  10. Existing error-mapping tests stay unchanged; new behaviour has new tests.
  11. Help line under the sign-in form: "Forgot your password? Ask your System Admin for a new temporary password." No link.
  12. Docs: `docs/design/prototype-spec.md`, one line in `docs/PROJECT-STATE.md`, one `docs/CHANGELOG.md` entry; the not-built list is in this plan.
- Out of scope: `apps/api`, `db/`, `.github/`, dependencies, `DECISIONS.md`; Employee ID and name on the change-password screen and the "Sessions end after N minutes" line (next slice FS-15-IDENT, needs Leo's OK on the contract); a reset flow and "Forgot password?" link (FS-17, CD-01); prototype demo panels.
- Success: all acceptance commands exit 0; CI `test` and `e2e` green on the exact head; `git diff` only under `apps/web` and `docs/`; every changed existing assertion listed.
- Risks: auth screen files (Risk high); the rail-to-sidebar change needs one small piece of session state (see decision 1); a mis-set ID prefix would make sign-in fail for everyone (decision 2, tested).
- Effort: one PR, six tasks.

## Architecture

- Components: `apps/web/src/shell/` (Shell, Sidebar, Rail), `apps/web/src/auth/` (SignInPage, ChangePasswordPage, fields, errors), `apps/web/src/index.css` (error token if missing).
- Data flow: unchanged. Sign-in still calls `authApi.signIn(employeeNo, password)`; the API request body is `{hr_employee_no, password}`.
- Key decisions:
  1. **Sidebar and rail.** `Shell` gets one `useState` flag `navCollapsed`, default `false`, kept for the page session only (not stored, not remembered: no cookie, storage or server value). From 760 px: `false` shows the full 236 px `Sidebar` (`md:flex`, group labels), `true` shows the `Rail`. The Sidebar gets a collapse button and the Rail's existing toggle expands back to the sidebar; the Rail's own label-expanded state is removed (the sidebar is the expanded form). If this needs more than that one flag (anything stored or remembered), Code stops and posts BLOCKED. Below 760 px nothing changes (bottom bar).
  2. **Employee ID form.** The API accepts `hr_employee_no` as digits only, no fixed length (`db/migrations/0007_auth.up.sql:30-31`, check `^[0-9]+$`; D024), and looks the user up by that exact string (`users.repository.ts:27`). So the web sends the digits only, without `EMP-`; the prefix is display only (D049 `EMP-000000` is the display form). No API change is needed. Pasting `EMP-000108` keeps `000108`; digits are never padded or trimmed beyond removing non-digits.
  3. **Errors.** A small pure mapper turns the VALIDATION `fields` (field name and code) into per-field messages; unknown names fall back to the form banner. Client checks run before sending and block the request. AUTH_FAILED stays "The Employee ID or password is not correct." (unchanged, generic).
  4. **Forgot password.** A plain text line, not a link, so it cannot be a dead link.

## Assertion changes (listed again, with exact lines, in the result)

| File:line (on main 5043956)                                      | Before                                                              | After                                                                                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/shell/Rail.test.tsx:9` and `:12-13`                | "is collapsed by default", `aria-expanded="false"`, `w-rail`        | the Rail renders only as the collapsed state; its toggle now expands to the sidebar; test renamed and re-asserted                                    |
| `apps/web/src/shell/Rail.test.tsx:26-34`                         | "shows the labels when expanded" (`initialExpanded`)                | removed with the Rail label-expanded state; the expanded form is covered by a new Sidebar test                                                       |
| `apps/web/src/shell/Shell.test.tsx:19-24`                        | sidebar `lg:flex`; rail `md:flex lg:hidden`; bottom bar `md:hidden` | sidebar `md:flex`; rail visible only when collapsed (no `lg:hidden`); bottom bar `md:hidden` unchanged                                               |
| `apps/web/e2e/shell.e2e.ts:15`                                   | 768 px expects `rail`                                               | expects `sidebar`                                                                                                                                    |
| `apps/web/e2e/shell.e2e.ts:132-168` "rail at 768 px" (two tests) | rail is the default at 768 px                                       | each test first clicks the sidebar collapse button to reach the rail, then asserts the same rail behaviour; the expand step goes back to the sidebar |
| `apps/web/e2e/shell.e2e.ts:289` (width sweep)                    | rail expected below 1024 px                                         | sidebar expected from 760 px                                                                                                                         |

Code re-checks these line numbers on the real head and lists any other assertion it must touch before changing it; an assertion that is not about the rail-or-sidebar breakpoint or the ID or error behaviour is not changed.

## Tasks

1. (Code) Shell: `navCollapsed` flag, Sidebar `md:flex` with collapse button, Rail shown only when collapsed with its toggle expanding the sidebar. Files: `apps/web/src/shell/Shell.tsx`, `Sidebar.tsx`, `Rail.tsx`, `index.css` if a token is needed. Check: `npm run typecheck`, `npm run lint`.
2. (Code) Update the listed shell assertions and add new Sidebar and Shell tests. Files: `Rail.test.tsx`, `Shell.test.tsx`, `apps/web/e2e/shell.e2e.ts`. Check: `npm test -w apps/web` green.
3. (Code) Employee ID field (prefix, digits only, paste, `000000`, numeric keyboard) and the help line. Files: `apps/web/src/auth/SignInPage.tsx`, `fields.tsx`. Check: new tests in `screens.test.tsx` or a new `signin-id.test.tsx` that the submitted value is digits only.
4. (Code) Per-field errors and client checks on sign-in and change-password, all unmet rules shown. Files: `apps/web/src/auth/errors.ts` (additions only; the existing mapping is not edited), `fields.tsx`, `SignInPage.tsx`, `ChangePasswordPage.tsx`, `passwordHint.ts`, new test file. Check: existing error tests unchanged and green; new tests for `fields` mapping, focus on the first invalid field, `aria-invalid`, `aria-describedby`, generic banner wording.
5. (Code) Playwright e2e for the new behaviour and screenshots at 768 and 1280 px, light and dark, into `docs/screens/fs-15-exact2/`. Files: `apps/web/e2e/auth.e2e.ts`, `screens.e2e.ts`, the screenshots folder. Check: `npm run e2e` green.
6. (Code) Docs: `docs/design/prototype-spec.md`, `docs/PROJECT-STATE.md` (one line), `docs/CHANGELOG.md` (one entry), the Status section of this plan. Check: `npm test`, `npm run build`, `npm run check:deps`, lint, typecheck all exit 0.

One commit per task, each starting with `FS-15-EXACT2`.

Model plan: build sonnet (Leo's request; web-only, 6 tasks); review opus (risk path `apps/web/src/auth/`, Risk high); fix sonnet, opus on a second attempt.

## Tests

- Tooling: Vitest (`npm test`), Playwright (`npm run e2e`; WebKit and Chromium run in CI; screenshots in Chromium), ESLint, `tsc`, Vite build, `npm run check:deps`.
- New tests: sidebar default from 760 px and collapse and expand; ID field digits only, paste with prefix, submitted body has digits only; per-field error markup and focus; every client check message; every unmet password rule listed; banner wording for AUTH_FAILED, AUTH_LOCKED, SESSION_EXPIRED and network never names ID or password alone; help line present and not a link.
- Pass means: `npm ci`, `npm test`, lint, typecheck, `npm run build`, `npm run check:deps` exit 0 and CI `test` and `e2e` are green on the exact head. `npm run test:db` is not touched (no API or database change).
- Cannot run in a cloud session: WebKit locally may differ; CI is the record.

## Merge plan

- Branch: `claude/fs-15-exact2`. One PR. Merge method: merge commit (not squash).
- Conditions: Lead's opus verdict `APPROVED` on the exact head with `Request check: N of N`; the owner proxy audit `PASS`; CI green on that head; every `loop_gh.py merge` gate. Risk high: Leo taps Merge himself; Code does not merge.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/web/, docs/design/prototype-spec.md, docs/screens/fs-15-exact2/, docs/plan-fs-15-exact2.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

## Readiness

| Item                                                               | Status       | Evidence                                                             |
| ------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------- |
| Repository, labels, skill, issue form, CI workflows, merge commits | READY        | readiness.py on 2026-12-04                                           |
| Rulesets                                                           | UNVERIFIED   | not readable on this plan (HTTP 403); `loop_gh.py merge` is the gate |
| Branch protection                                                  | NOT REQUIRED | none on a private free-plan repo                                     |
| Database and migrations                                            | NOT REQUIRED | no schema change                                                     |
| API change                                                         | NOT REQUIRED | the API already accepts digits only (`0007_auth.up.sql:30-31`)       |
| Secrets, connectors, external APIs, hosting, deploy                | NOT REQUIRED | web only; deploy off                                                 |
| Playwright browsers                                                | READY        | the `e2e` CI job from FS-15-E2E                                      |

Checklist for the owner: reply `APPROVED` (or `REVISE: <notes>`); confirm decision 1 (one session-only flag in `Shell`, nothing remembered); when the PR is reviewed and the proxy audit says `PASS`, tap Merge.

## Status

APPROVED by Leo (delegate) on 2026-12-04. Built; in review.

Decisions: one session-only `navCollapsed` flag in `Shell` (nothing stored); the rail is rendered only when collapsed, so below the assertions the default Shell has no rail in the DOM; focus moves to the counterpart toggle after a collapse or expand; the web sends digits only (API: digits only, `0007_auth.up.sql:30-31`); no API change; sign-in VALIDATION `fields` and change-password `fields` map to inputs, other errors keep the banner.

Assertions changed (file:line on main 5043956 -> action):

- `apps/web/src/shell/Rail.test.tsx:9-13`: "is collapsed by default" renamed "is the collapsed state only" (Rail now takes `onExpand`); label `Show navigation labels` -> `Show full navigation`; `\bw-rail"` -> `\bw-rail\b` (class order).
- `Rail.test.tsx:26-34` "shows the labels when expanded": removed (the expanded form is the Sidebar; new `Sidebar.test.tsx`).
- `apps/web/src/shell/Shell.test.tsx:13-17`: three regions -> sidebar and bottom bar, no rail; new collapsed-state test (extra assertion, same breakpoint topic).
- `Shell.test.tsx:19-24`: sidebar `lg:flex` -> `md:flex`; rail `md:flex lg:hidden` -> asserted only in the collapsed render without `lg:hidden`.
- `Shell.test.tsx:~38-41` aria-current count 3 -> 2 (extra assertion, same topic: no rail by default).
- `apps/web/e2e/shell.e2e.ts:15`: 768 px expects `rail` -> `sidebar`.
- `shell.e2e.ts:132-168` "rail at 768 px" (two tests): rewritten as "sidebar and rail at 768 px"; each reaches the rail with the collapse button first, then asserts the same rail behaviour; expand returns to the sidebar; label-expanded steps removed with the Rail label state.
- `shell.e2e.ts:289` width sweep: no change needed (it only checks overflow; there is no nav expectation).
  No other existing assertion was changed.

Test results (Chromium; WebKit runs in CI only): `npm test -w apps/web` 208 passed; `npx playwright test --project=chromium` 103 passed.
