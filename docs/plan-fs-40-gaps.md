# Plan: fs-40-gaps

Task ID for commits: `FS-40-GAPS` (every commit, the plan commit included). Repo confirmed: lheiiyy/tdms, started from updated `main` (1f837f7, PR #237). This is one slice in three PRs that closes the repository gaps B3, B4 and B5 of `docs/FS-40-CHECKLIST.md` section 0. It does not do FS-40, and it does not touch B1 (`PRODUCTION_REFUSED`) or B2 (production file store). Leo approved the order on 2026-12-28. No production environment, account, secret, deploy, tag, paid service, schema, migration, PERMISSIONS change, new dependency or real personal data.

## Goal

- Problem: Leo cannot yet run the restore drill (no operator script, no written procedure), run one ship check (no command), or go through the security review (no response headers set).
- Users: Leo (System Admin) runs the drill and the check; every web user gets the headers.
- Scope: PR 1 (B5), PR 2 (B3), PR 3 (B4), merged in that order, each branched from updated `main` (no stacked PRs).
- Out of scope: B1, B2, any account, secret, environment, deploy, tag, email provider, schema, migration, PERMISSIONS change, new HTTP route, new dependency.
- Success: each PR passes `npm ci`, lint, typecheck, `npm test` and `npm run test:db` on its exact head; statuses in the checklist say "fixed in PR n, verify on the host" and never "verified on production".
- Risks: a CSP that breaks the Vite build or the web-to-API calls; a header test that proves the code and not the host; the ship check printing a secret or reaching the network; the drill script pointed at the main database.
- Effort: M. Three PRs.

### Leo decides

None. If a point needs Leo, stop with `needs-leo` and a question with options and a pick.

## Tasks

All tasks: agent Code, branches `claude/fs-40-gaps-pr1`, `claude/fs-40-gaps-pr2`, `claude/fs-40-gaps-pr3` (the plan itself is on `claude/fs-40-gaps`). One commit per milestone, each starting with `FS-40-GAPS`. Stop after each PR until it is merged, then branch the next from updated `main`.

PR 1, B5 security headers.
1. **T1 API headers.** A small hand-written middleware `apps/api/src/startup/security-headers.ts`, wired in `apps/api/src/main.ts` (and the test app helper if one exists). Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (JSON API), and `Strict-Transport-Security` only when the request is secure (`req.secure`, or `X-Forwarded-Proto: https`) and `APP_ENV` is not `development` or `test`; keeps `X-Powered-By` off. Test: `apps/api/src/startup/security-headers.spec.ts` asserts each header, and that HSTS is absent on a plain request and in `development` and `test`. Check: spec passes.
2. **T2 Static site headers.** `render.yaml` gets `headers` entries on `tdms-web-staging` (nosniff, frame protection, referrer policy, a CSP with `default-src 'self'`, `connect-src 'self'`, no inline script, `frame-ancestors 'none'`; HSTS is left to the host, noted in the file). Test: `tools/render-blueprint.test.mjs` gets cases that the block carries each header and no `value:` line is added. Check: `npm test` passes; the Vite `apps/web/dist/index.html` has no inline script (read while writing).
3. **T3 Status documents.** `docs/FS-40-CHECKLIST.md` (row XS-4 and section 0 B5: "fixed in PR 1, verify on the host"), `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (item 25, B5 only).

PR 2, B3 restore drill for the operator.
4. **T4 Operator script.** `apps/api/src/scripts/restore-drill.ts` and `apps/api/package.json` script `restore:drill` (pattern of `backup:nightly`). Takes the backup id and the target database URL from arguments or settings of one run; prints `ok`, `problems` and the table count, never a URL or secret; refuses a missing argument, and the service already refuses the main database. No HTTP route, so no PERM id. Tests: `apps/api/src/scripts/restore-drill.spec.ts` (argument and settings checks, no URL echoed); the existing `restore-drill.int.spec.ts` is reused. If a new PERM id, schema change or dependency turns out to be needed: stop and report BLOCKED.
5. **T5 Procedure.** `docs/RESTORE-PROCEDURE.md` (new): plain numbered steps (PLAN §15 item 13(d)), what the script prints, what a pass looks like (`ok: true`, `problems: []`, counts equal to the manifest). Also update the service comment "There is no route for it" if needed to name the script.
6. **T6 Status documents.** Checklist section 0 B3 and row B-7, PROJECT-STATE, CHANGELOG, PLAN §15 (item 25, B3 only), `docs/README.md` index line.

PR 3, B4 ship check.
7. **T7 Ship-check script.** `tools/ship-check.mjs`, `tools/lib/ship-check-steps.mjs` if a helper is needed, and root `package.json` script `ship-check`. Runs checklist A-1 to A-8 and A-10 to A-13 in order, stops at the first failure, prints one pass or fail line per step and the exact `git rev-parse HEAD`; the environment passes through without being printed; no network except `npm audit`. Test: `tools/ship-check.test.mjs` for the step list (names and order), stop at first failure, and no secret in output. Check: the test passes and is picked up by `npm test`.
8. **T8 Docs and status.** Checklist row A-9 (the command replaces the stand-in), `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (item 25, B4 only). `CLAUDE.md` is changed only if its "Skills" line still names `/ship-check` and needs the pointer; it does name it, so one short clause is added there (flagged Risk: high, Leo's proxy audits).

Model plan: build sonnet; review opus (security headers and operator tooling); fix sonnet, opus on a second attempt

## Tests

- New: header spec (API), render blueprint header cases, restore-drill script spec, ship-check test. Reused: `restore-drill.int.spec.ts`.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test` and `npm run test:db` exit 0 on the exact head of each PR; no file mode 100755 added; CI `test` and `e2e` green; a final search shows no secret value or real address in the diff. The host's real headers and a real restore cannot be tested in a cloud session; the checklist says "verify on the host".

## Merge plan

- Branch: `claude/fs-40-gaps-pr1`, then `-pr2`, then `-pr3`, each from updated `main`. Merge method: merge commit (not squash), in order PR 1, PR 2, PR 3. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merge under Leo's Rules v2 option B. Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-40-GAPS`, for example `FS-40-GAPS T1: API security headers`.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-40-gaps.md, apps/api/src/startup/, apps/api/src/main.ts, apps/api/src/scripts/restore-drill.ts, apps/api/src/scripts/restore-drill.spec.ts, apps/api/src/backup/restore-drill.service.ts, apps/api/package.json, render.yaml, tools/render-blueprint.test.mjs, tools/ship-check.mjs, tools/ship-check.test.mjs, tools/lib/, package.json, CLAUDE.md, docs/RESTORE-PROCEDURE.md, docs/FS-40-CHECKLIST.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/README.md

Note on scope: `apps/api/package.json`, root `package.json`, `render.yaml` and `CLAUDE.md` are config files named by the request, so they are in scope. A change outside this line makes the merge wait for the owner.

## Request coverage

| Request item | Task(s) |
| --- | --- |
| PR 1: API headers (nosniff, frame, referrer, CSP, conditional HSTS), no dependency | T1 |
| PR 1: static site `headers` in render.yaml, CSP for the Vite build | T2 |
| PR 1: tests (API headers, render.yaml headers) | T1, T2 |
| PR 1: XS-4 and B5 "fixed in PR n, verify on the host" | T3 |
| PR 2: npm script for the RestoreDrill, no HTTP route, no new PERM | T4 |
| PR 2: docs/RESTORE-PROCEDURE.md with pass description | T5 |
| PR 2: tests (reuse integration test, script argument and settings test) | T4 |
| PR 2: STOP and BLOCKED on new PERM, schema or dependency | T4 |
| PR 3: `npm run ship-check` running A-1 to A-8 and A-10 to A-13, stop at first failure, one line per step, commit hash, no secret, no network except audit | T7 |
| PR 3: document in A-9, and CLAUDE.md Skills line only if it names `/ship-check` | T8 |
| PR 3: tests for step list and failure handling | T7 |
| Each PR updates PROJECT-STATE, CHANGELOG, PLAN §15 (B3, B4, B5 only) | T3, T6, T8 |
| Out of scope respected (B1, B2, accounts, secrets, deploy, tag, schema, PERMISSIONS) | Files in scope line; all tasks |
| Acceptance (npm ci, lint, typecheck, test, test:db, no 100755, CI green, no secret, commits start with `FS-40-GAPS`) | Tests, Merge plan |
| Files named up front in the plan | Files in scope line |

## Readiness

| Row | Status | Note |
| --- | --- | --- |
| Repo identity (lheiiyy/tdms) | READY | Clone and issue match |
| Blocked by (none open; FS-39 merged, FS-40-PREP merged as #237) | READY | On `main` |
| Source documents (CLAUDE.md, PROJECT-STATE, PLAN, FS-40-CHECKLIST, render.yaml, restore-drill.service.ts) | READY | Read for this plan |
| Database for `test:db` | READY | CI Postgres 16 service; not run in the Lead's session |
| Browser tests (e2e) | READY | Runs in CI |
| New dependency, permission id, schema, secret, account, paid service | NOT REQUIRED | Any of these means BLOCKED |
| Host header behaviour (Render) | UNVERIFIED | Cannot be checked from the repo; checklist says "verify on the host" |
| CLAUDE.md edit (Risk: high file) | NEEDS SETUP | Leo's proxy audit before merge of PR 3 |

Owner checklist: reply `APPROVED`; after each PR, the proxy audit and merge; later, verify headers on the staging host.

AWAITING APPROVAL
