# Plan: FS-40-APICONTRACT

Issue #257. Task ID for commits: `FS-40-APICONTRACT` (every commit, the plan commit included, starts with it). Not a ROADMAP row, so it is its own slice. Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md`. Request items, N = 5 for the D083 `Plan check`: (1) fix the field name in the `auth.signIn` row (line 128) to `hr_employee_no`; (2) make that row's response match the built contract `{user{user_id, hr_employee_no, short_name, role_code}, must_change_password, capabilities, scope, flags, acting_as?}`; (3) grep the docs for other sign-in mentions of `employee_id` and fix only those; (4) no change to any route, code, schema, permission, scoring or config file; (5) status documents in the same PR (PROJECT-STATE row, paragraph, Recently merged, Next slices; CHANGELOG; PLAN section 15 item 25(g)). Code starts from updated `main`.

## Goal

Close PLAN section 15 item 25(g): the older table row `auth.signIn` in `docs/API-CONTRACT.md` (section 5, line 128) names the sign-in field `employee_id (digits)` and an older response, while the API, the web client and the "as built" row (line 563, `POST /api/v1/auth/sign-in`) use `hr_employee_no`. Edit the old row to match the built contract. `docs/UAT-PLATFORM.md` line 22 says the gap exists; it is updated to say it is closed. `auth.requestReset` keeps `identifier` (FS-17, already correct) and is not touched. Out of scope: any code, API, web, schema, permission, scoring or config change; B1; secrets; deploy; real personal data; a new dependency; non-sign-in uses of `employee_id` (for example the `employee_id` foreign keys in `DATA-MODEL.md`).

## Tasks

Model plan: build sonnet; review opus (Risk: high, authority document); fix sonnet, opus on a second attempt

1. Confirm (Code). Read `apps/api/src/auth` and the web client `apps/web/src/auth/client.ts` only to confirm the built field names (read, do not change). Check: the names equal those in line 563. If they differ, stop and report `BLOCKED — REASON — DECISION REQUIRED`.
2. Contract fix (Code). In `docs/API-CONTRACT.md` line 128 change the input to `hr_employee_no` (text, as entered; digits for a sign-in account) and `password`, and the output to the built shape, keeping the throttle and audit notes and adding "as built, see section 12". Fix any other sign-in mention of `employee_id` found by grep in `docs/` outside `docs/archive/`. Check: grep shows no sign-in `employee_id` left; the diff touches only sign-in text.
3. Status documents (Code). `docs/PLAN.md` section 15 item 25(g) marked CLOSED by FS-40-APICONTRACT with the date; `docs/UAT-PLATFORM.md` line 22 reworded; `docs/PROJECT-STATE.md` (slice row, paragraph, Recently merged, Next slices); `docs/CHANGELOG.md` (one entry); this plan's Status section.
4. Verify (Code). Run the acceptance list in Tests; the phase 2 result carries `Plan check: 5 of 5 request items covered`.

Commits (all start with `FS-40-APICONTRACT`): the plan, then task 2, then task 3.

## Tests

- Tooling: `npm ci`, `npm run lint`, `npm run typecheck` and `npm test` exit 0 on the exact head; `git diff --name-only origin/main` lists only files under `docs/`; no file mode 100755 added; no secret in any file.
- CI: `test` and `e2e` green on the exact head.
- Cannot run in a cloud session: nothing; this is a documents-only slice.

## Merge plan

- Branch: `claude/fs-40-apicontract`. Merge method: merge commit. One PR (title starts `FS-40-APICONTRACT`, body `Refs #257`).
- Conditions: the owner's `APPROVED`; a Lead verdict on the exact head with `Request check: 5 of 5 items done`; green checks on that head; an Opus audit by Leo's proxy session (`PASS`); Leo taps Merge himself (D084).
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: docs/API-CONTRACT.md, docs/UAT-PLATFORM.md, docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-40-apicontract.md

Readiness: repository, labels, CI and merge commits READY; rulesets UNVERIFIED (`loop_gh.py merge` is the gate); database, secrets, hosting and connectors NOT REQUIRED.

Checklist for Leo by hand: (1) reply `APPROVED`; (2) after Code's READY and the Lead's verdict, tap Merge on GitHub yourself (Risk: high).

APPROVED by lheiiyy on 2026-12-31

## Status

Built 2026-12-31. Built names confirmed (`apps/web/src/auth/client.ts`: `hr_employee_no`, `password`). Edited: API-CONTRACT line 128, PLAN 25(g), UAT-PLATFORM line 22, PROJECT-STATE, CHANGELOG. Remaining `employee_id` hits are DATA-MODEL foreign keys and old plans (not sign-in), untouched. `npm test`: see the PR.
