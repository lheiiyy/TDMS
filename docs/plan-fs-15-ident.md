# Plan: fs-15-ident

Issue #137. Task ID for commits: `FS-15-IDENT` (every commit, the plan commit included, starts with it). A follow-up to FS-15-EXACT2, its own slice (not a ROADMAP row). Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Revised by Leo's owner decision of 2026-12-09 (option A: web only).

## Goal

Show the signed-in name and Employee ID on the forced change-password screen, so a person can confirm the account is the right one. Web only. Reason there is no API change: `GET /api/v1/auth/me` and the sign-in reply already return `hr_employee_no` in the user block (`apps/api/src/auth/auth.controller.ts`, API-CONTRACT section 12), and the web type `SessionUser` already has it.

Request items (N = 5, for the D083 `Plan check`):

1. Web: `ChangePasswordPage` shows a read-only "Signed in as" block: `short_name`, and under it `EMP-` plus `hr_employee_no` in monospace (prefix is display only, D049). Plain formal English, prototype tokens, mobile first. Empty or missing `hr_employee_no`: name only, no error.
2. No change in `apps/api`, `docs/API-CONTRACT.md` or `packages/shared`; no new field (reason above).
3. Docs: only `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this plan file.
4. Tests: Vitest for the `EMP-` display form and the missing-value case; one Playwright check (Chromium, mocked routes) that the screen shows the name and `EMP-` plus digits; existing tests pass; no new dependency.
5. Out of scope: public session-policy endpoint and session-limit line, full legal name, any migration, schema, permission or scope change, the `aria-controls` cleanup, hosting, FS-17, FS-18.

## Tasks

Model plan: build sonnet; review sonnet (change is display only, in `apps/web/src/auth`, no session or sign-in logic; score low); fix sonnet, opus on a second attempt

1. Display helper and block (Code). Add a pure function `employeeIdLabel(hrEmployeeNo: string | undefined): string | undefined` (returns `EMP-` plus the stored digits as is, never padded; `undefined` for empty or missing) in `apps/web/src/auth/fieldErrors.ts` or a new `apps/web/src/auth/identity.ts`. In `ChangePasswordPage.tsx` take a new prop `employeeNo?: string` and draw the "Signed in as" block above the form (name, then the Employee ID in the mono token); `AuthGate.tsx` passes `state.user.hr_employee_no`. The eyebrow text and every other behaviour stay. Check: `npm run test -w apps/web` passes.
2. Vitest (Code). In `apps/web/src/auth/screens.test.tsx` (or a new test file next to it): the block shows name and `EMP-1001` for `hr_employee_no: '1001'`; leading zeros are kept (`000108` gives `EMP-000108`); empty string and missing value show the name only and no `EMP-`; the helper is unit tested. Check: tests fail without the change and pass with it.
3. Playwright (Code). One test in `apps/web/e2e/` (Chromium, mocked `/api/v1/auth/*`, `must_change_password: true`): the screen shows the user name and `EMP-` plus the mocked digits, at 360 px. Optional screenshot of the screen in `docs/screens/fs-15-ident/` (light, 360 px). Check: `npm run e2e -w apps/web` exit 0.
4. Docs (Code). `docs/PROJECT-STATE.md` (slice noted, Open follow-ups line if any) and `docs/CHANGELOG.md`. Check: both name FS-15-IDENT and say that no API or contract changed.

## Tests

- Vitest (apps/web) and Playwright Chromium with mocked routes, as above. "Tests pass" means: `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build` exit 0, `npm run e2e -w apps/web` passes, CI green on the exact head, and `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: WebKit may be unavailable locally (CI runs it); a real iPhone check stays with Leo (open follow-up, unchanged).

## Merge plan

- Branches: `claude/fs-15-ident` for this plan; build branch `claude/fs-15-ident-build` from updated `main`. One PR, no stacked PRs.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, CI green on that head, `Plan check: N of N` in Code's result. Risk is normal by the loop's own rule (display only, no file in `risk_paths`), so Code merges after every `loop_gh.py merge` gate (D073, D084); if the diff reaches a risk path the merge waits for Leo.
- Release policy: no deploy.
- Commits: FS-15-IDENT: <what changed>

Risk: normal
CI required: yes
Files in scope: docs/plan-fs-15-ident.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/screens/fs-15-ident/, apps/web/src/auth/, apps/web/e2e/

## Readiness

| Item                                             | Status       | Evidence                                                |
| ------------------------------------------------ | ------------ | ------------------------------------------------------- |
| Repo access, labels, skill, issue form           | READY        | readiness.py: all present                               |
| `hr_employee_no` in `/auth/me` and `SessionUser` | READY        | `apps/web/src/auth/client.ts:170`, `auth.controller.ts` |
| CI (3 workflows), merge commits                  | READY        | readiness.py                                            |
| Open PRs touching `apps/web/src/auth`            | READY        | 0 open                                                  |
| Playwright Chromium                              | READY        | `apps/web/e2e/` exists                                  |
| WebKit locally                                   | UNVERIFIED   | CI runs it; cloud may not                               |
| New dependency or service                        | NOT REQUIRED | none                                                    |

Leo's steps: reply `APPROVED`; no merge tap is needed for Risk: normal unless a gate stops the merge.

APPROVED by Leo (owner) on 2026-12-09

## Status

Built on `claude/fs-15-ident-build`. Decisions: owner amendments applied (eyebrow `First sign-in`; dark mode uses the existing derived tokens; leading zeros kept). No screenshot committed (optional in the plan). Results: `npm test` pass (legacy 133, API 171, web 213); lint, typecheck, `lint:layers`, `check:deps`, `build` exit 0; `npm run e2e -w apps/web` Chromium 104 passed. `npm run test:db` not run (no database change). Note: `route.py` rates the diff Risk: high because `apps/web/src/auth` is a risk path, so the merge waits for Leo's Merge tap (amendment 3).
