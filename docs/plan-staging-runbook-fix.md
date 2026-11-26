# Plan: staging-runbook-fix

Issue #112. Task ID for commits: `FS-14-FIX`. This is a fix slice, not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity checked: `lheiiyy/tdms`.

## Goal

The first-Admin runbook in `docs/STAGING.md` cannot be followed: step 1 says Render, then Shell, but Render free web services have no Shell and no one-off jobs, and staging runs on the free instance (D082, D090). Rewrite the steps so Leo runs the script on his own computer. The script `apps/api/src/scripts/bootstrap-admin.ts` is correct and is not changed. The runbook does not tell Leo to upgrade; a paid Shell is mentioned only as his decision. Also: state the HTTP status of `CONFIG_MISSING` in API-CONTRACT section 4, tighten the D091 "Consequences" wording, and update the status docs. Out of scope: any code, the script, tests, dependencies, workflows, hosting or Render plan changes, FS-16.

## Tasks

1. Rewrite "First Admin on staging" in `docs/STAGING.md` (Code, sonnet). Keep the opening paragraph, the staging-only and synthetic-data rule (no real employee data before FS-33) and "Worked when". New numbered steps, plain formal English: (a) on Leo's computer (Node 22, a clone of the repo): `npm ci`, then `npm run build -w @tdms/api`; (b) in a terminal set, for that one command only and never in a file in the repository: `APP_ENV=staging`, `DATABASE_URL` (the Neon staging connection string, direct non-pooled host, `sslmode=require`, the same rule as the API; a placeholder only in the text), `WEB_ORIGIN=https://tdms-web-staging.onrender.com`, and `CI` unset; (c) run `node apps/api/dist/scripts/bootstrap-admin.js --employee-no <made-up digits> --short-name "<name>"`; (d) type the temporary password twice (not shown); (e) note the printed user ID; (f) sign in and change the password as today. Add: the Neon free database wakes slowly (the first connection can take several seconds); migrations already ran at the last staging deploy (the API applies them at start) and the script needs migration 0007 and says so if it is missing. Add one short note that Render's paid Shell is another way, costs money and is Leo's decision, with no recommendation. Add the refusal lines, one line each, read from the script: "Refused: the database already holds a user." (a user exists; nothing saved), "Refused: no password. Set BOOTSTRAP_ADMIN_PASSWORD, or run in a terminal to be asked for it." (no terminal), "Refused: configuration is missing or invalid." followed by problem lines (a variable above is missing or wrong), plus "Refused: the two passwords did not match." and "Refused: the bootstrap does not run in CI." (`CI` is set). Files: `docs/STAGING.md`. Check: `git diff --stat` shows only this file; `grep -n "Shell" docs/STAGING.md` shows only the note about the paid Shell in this section; no connection string or password text.
2. API-CONTRACT section 4 (Code, sonnet): in the `CONFIG_MISSING` row of the error table, add that it is answered with HTTP 503 and the failure envelope, and fails closed. No other change to the file. Files: `docs/API-CONTRACT.md`. Check: `git diff` shows one changed line.
3. D091 (Code, sonnet): in "Consequences" say precisely that a running `main` CI is never cancelled and that GitHub keeps only one pending run per concurrency group, so the middle one of several quick pushes to `main` can be replaced by the newest. No other change; no other decision is edited. Files: `docs/DECISIONS.md`. Check: `git diff` touches only the D091 Consequences paragraph.
4. Status docs (Code, sonnet): one line in `docs/CHANGELOG.md`; one line in `docs/PROJECT-STATE.md` closing the note "Leo's step: run the bootstrap on staging" so it points to the new `docs/STAGING.md` steps and says the first Admin is needed only from FS-16. The `## Slice status` table format is not touched. Files: `docs/CHANGELOG.md`, `docs/PROJECT-STATE.md`. Check: the roadmap page parser test passes.

Commits: one per task, each `FS-14-FIX: <what changed>`. One push only (Actions minutes).

Model plan: build sonnet; review opus (authority document docs/DECISIONS.md, so Risk: high); fix sonnet, opus on a second attempt

## Tests

- `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps` exit 0 (docs only; the roadmap page parser test in `npm test` must still pass).
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- No new test: text change only. Nothing here is blocked in a cloud session. Phase 2 result carries `Plan check: N of N`; the Lead verdict carries `Request check: N of N` on the exact head with green CI (D083).

## Merge plan

- Branch: `claude/staging-runbook-fix`. Merge method: merge commit (D073, D084), never squash; delete the branch after the merge.
- Merge conditions: an approved Lead verdict on the exact head with the `Request check` line, green checks on that head, the Opus audit `PASS` from Leo's proxy session (CLAUDE.md, cross-audit step 4), and Leo's own Merge tap.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: docs/plan-staging-runbook-fix.md, docs/STAGING.md, docs/API-CONTRACT.md, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

Readiness: repository, labels, CI and merge method are READY; secrets, hosting changes, database changes, browser tests and external APIs are NOT REQUIRED; branch rules are UNVERIFIED (private repo on a free plan, the loop's `merge` is the only gate). Owner checklist: reply `APPROVED`; after the Lead's verdict and the Opus audit, tap Merge yourself.

APPROVED by lheiiyy on 2026-11-25

## Status

Built on sonnet; tests below.
