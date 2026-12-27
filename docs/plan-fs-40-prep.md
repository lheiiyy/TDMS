# Plan: fs-40-prep

Task ID for commits: `FS-40-PREP` (every commit, the plan commit included). This is a docs-only preparation for FS-40 (docs/PLAN.md §6). It is not a PLAN row of its own and does not do FS-40: no production environment, no account, no secret, no deploy, no tag, no code, config, workflow, package or migration change, no restore drill and no real personal data. Leo chose this on 2026-12-27 ("A: prepare the checklist and UAT script"). Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-39 PR 3, PR #235, 1d13c1e).

## Goal

- Problem: FS-40 (foundation exit and pre-live check, Milestone M3) has no written checklist or UAT script, so Leo has nothing to follow on the day he creates the production environment, closes the personal-data follow-ups and tags `schema-foundation`.
- Users: Leo (product owner) reads and runs the checklist from a tablet. Documents only.
- Scope (request items 1 to 4):
  1. `docs/FS-40-CHECKLIST.md`, ordered, four groups: (a) what Claude can verify in the repo now, each with the exact command and where the result is read (`npm audit`, `npm ls --all`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, a secret scan of git history with a tool already available or named as a Leo step, `/ship-check`); (b) what only Leo can do, each with the exact click path or command and the expected result (create the production environment on the hosting chosen in D082 and D090, secrets, accounts, the email provider decision CD-01, a dated backup and the restore drill, deploy to live, tag `schema-foundation`); (c) the personal-data follow-ups of `docs/PERSONAL-DATA-GATE.md` that must close before real data, each with owner and status exactly as recorded (no status invented); (d) the scoped security review questions for authentication, authorization, files and XSS, each pointing to the code area and the existing test that covers it, with a "Not covered" column for gaps found.
  2. `docs/UAT-PLATFORM.md`: a UAT script on synthetic data for the platform parts of FS-01 to FS-39 (sign in and out, password reset, roles and permissions, users administration, master data, imports with review, people screens, deactivation approval, queue, delegations). Each step has who, what to click or call, expected result and a pass or fail box. Clearly fake values only.
  3. Status documents in the same PR: `docs/PROJECT-STATE.md` (FS-40 prep documents written; FS-40 itself waits for Leo), `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (new open items found while writing, such as test or doc gaps; never an item closed without verification), and one index line in `docs/README.md`.
  4. Out of scope: any code, config, workflow, package or migration change; creating or changing any account, secret, environment or deploy; running the restore drill; creating the tag; real personal data.
- Success: both documents exist and every command, path and test file they cite exists in the repository (checked while writing); status documents are in step; the acceptance commands exit 0 on the exact head.
- Risks: a wrong command or a cited test that does not exist would mislead Leo on the day; a status copied wrongly from the gate; a real address, secret or personal value slipping into an example. Mitigations: each command is run or read from `package.json` and the workflows, each cited test file is checked with a file search, statuses are copied from the gate document with its section number, and a final search for secrets, addresses and real names runs before READY.
- Effort: M (documents only). One PR.

### Leo decides

None. Where a point needs Leo, the checklist says "Leo decides" with options and a pick (for example CD-01, the email provider; the secret scan tool when none is installed).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-40-PREP`, on branch `claude/fs-40-prep`. The plan commit comes first.

1. **T1 Checklist groups (a) and (b), request item 1.** `docs/FS-40-CHECKLIST.md` (new). Reads CLAUDE.md, PROJECT-STATE, PLAN FS-40 row and §13 and §15, STAGING (runbook, backups, restore), DECISIONS D082, D090, D095, D096, D097, TEST-STRATEGY. Check (pass/fail): every command in group (a) is a script of `package.json` or a tool present in the cloud shell (or marked as a Leo step), and its result location is named; every Leo step has a click path or command and an expected result.
2. **T2 Checklist groups (c) and (d), request item 1.** Same file. Reads PERSONAL-DATA-GATE ("Follow-ups before real data"), PERMISSIONS, ARCHITECTURE, and the auth, authz, file and XSS code areas and their tests. Check: each follow-up of the gate appears once with owner and recorded status; every code area and test file cited in (d) exists (file search); each gap goes in "Not covered".
3. **T3 UAT script, request item 2.** `docs/UAT-PLATFORM.md` (new). Reads the web routes and API contract for the screens and endpoints named. Check: each listed area has numbered steps with who, action, expected result and a pass or fail box; only fake values (for example `uat.user@example.test`); no real name, address, ID or secret.
4. **T4 Status documents, request item 3.** `docs/PROJECT-STATE.md` (paragraph, "Next slices", the FS-40 row note), `docs/CHANGELOG.md`, `docs/PLAN.md` §15, `docs/README.md` (index). Check: `npm test` passes (docs lint included); §15 lists only open items found while writing, none closed.

Model plan: build sonnet; review sonnet (docs only; opus only if the Lead finds a security-relevant claim in group (d)); fix sonnet, opus on a second attempt

## Tests

- No code changes, so no new tests. Each cited command and test file is checked while writing (documented in the PR result).
- "Tests pass" means `npm ci`, lint, typecheck and `npm test` (docs lint included) exit 0 on the exact head; no file mode 100755 added; CI `test` and `e2e` green on the exact head; a final search shows no real personal data, secret value or real address in the diff. `npm run test:db` is not needed (no database file touched). Nothing needs an external account.

## Merge plan

- Branch `claude/fs-40-prep`; one PR; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, then the merge as D084 and Rules v2 allow for the stated risk. Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-40-PREP`, for example `FS-40-PREP T1: checklist groups a and b`.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-40-prep.md, docs/FS-40-CHECKLIST.md, docs/UAT-PLATFORM.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/README.md

Note on Risk: the request says `Risk: normal (documents only)`. The loop's risk floor marks the request high only because its text mentions authentication (a keyword match), and the floor may be raised but never lowered. The change itself is documents only. If Leo wants it treated as normal, he replies `REVISE: Risk normal`.

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1a. Checklist: what Claude can verify now, with commands and result location | T1 |
| 1b. Checklist: what only Leo can do, with click path or command and expected result | T1 |
| 1c. Checklist: personal-data follow-ups with owner and recorded status | T2 |
| 1d. Checklist: scoped security review questions with code area, test and "Not covered" | T2 |
| 2. UAT script on synthetic data, all listed areas, who, action, expected result, pass or fail | T3 |
| 3. Status documents (PROJECT-STATE, CHANGELOG, PLAN §15) | T4 |
| 4. Out of scope respected (no code, config, workflow, package, migration, account, secret, deploy, drill, tag, real data) | Files in scope line; all tasks |
| Acceptance (`npm ci`, lint, typecheck, `npm test`, no 100755, CI green, no real data, commits start with `FS-40-PREP`) | Tests, Merge plan |
| Files named up front in the plan | Files in scope line |

## Readiness

| Row | Status | Note |
| --- | --- | --- |
| Repo identity (lheiiyy/tdms) | READY | Clone and issue match |
| Blocked by FS-39 (PLAN FS-40 row) | READY | FS-39 PR 3 merged (PR #235); this request is documents only |
| Source documents (PERSONAL-DATA-GATE, STAGING, DECISIONS, TEST-STRATEGY) | READY | On `main` |
| CI and Postgres service | READY | `ci.yml` (`test` and `e2e`) |
| Secret scan tool for git history | UNVERIFIED | Checked while writing T1; if none is installed the checklist names it as a Leo step ("Leo decides", with a pick) |
| Production environment, accounts, secrets, CD-01 email provider | NOT REQUIRED | Leo's steps, written in the checklist, not done here |
| Browser tests | NOT REQUIRED | No screen |

Readiness: ready to build. No decision is needed from Leo and nothing is BLOCKED. Reply `APPROVED` to build.

APPROVED by lheiiyy on 2026-12-27

## Status

Built (PR #237): T1 and T2 `docs/FS-40-CHECKLIST.md`, T3 `docs/UAT-PLATFORM.md`, T4 status documents. Decisions: PLAN §15 item 25 holds the gaps found (production refused by the settings rule, no production file store, no restore drill route, no `/ship-check`, no security headers, no hostile-string web test, API-CONTRACT sign-in field name, secret scanning off). The secret-scan tool was UNVERIFIED and is a Leo decision in the checklist (A-14). Tests: `npm ci`, `npm run lint`, `npm run typecheck` and `npm test` exit 0 on the branch; no file mode 100755 added; no secret, real address or real personal data in the diff.
