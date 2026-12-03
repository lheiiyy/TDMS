# Plan: docs-sync-01

Issue #121. Task ID for commits: `DOCS-SYNC-01` (every commit, including this plan commit, starts with it). A docs task and its own slice, not a ROADMAP row; Leo's `APPROVED` on this plan is the slice approval. Repo identity checked: lheiiyy/tdms.

## Goal

Bring `docs/PROJECT-STATE.md` and `docs/STAGING.md` in line with the repo as of 2026-12-03, and add one CHANGELOG entry. Docs only: no code, config, dependency or decision change. Out of scope: any file outside `docs/`; new decisions (an unclear fact is written as an open item and named in the result).

Request items (N = 11, for the D083 `Plan check`):

1. PROJECT-STATE header rewritten to the current state (NestJS + PostgreSQL + React, staging on Render and Neon, M1 reached on 2026-12-03).
2. FS-16 Done (PR #115, merge 0afa102), FS-16-FIX Done (PR #119, merge 92dcbf0), PR #117 (lockfile bump) and PR #110 recorded.
3. Next slices listed in the agreed order: CI-E2E, FS-15-FIX (theme), small slices (sslmode verify-full, a Render Blueprint entry for the web site, bootstrap without PORT), M2 decision pack, FS-18.
4. STAGING (a): the bootstrap needs `PORT` as well as `APP_ENV`, `DATABASE_URL` (direct Neon host, no `-pooler`) and `WEB_ORIGIN`.
5. STAGING (b): PowerShell may block `npm.ps1`; the one-line fix `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or use `npm.cmd`.
6. STAGING (c): the argon2 native module needs the Microsoft Visual C++ Redistributable on Windows.
7. STAGING (d): a first connection to a sleeping Neon database can fail once; run the command again.
8. STAGING (e): the free API and database sleep, so the first load takes 30 to 60 seconds; the app shows a starting message and a retry screen (FS-16-FIX).
9. STAGING (f): the FS-16 checklist L3 step 4 contradiction with D092 corrected to the same-origin setup (`VITE_API_BASE_URL` is the web site's own URL).
10. CHANGELOG: one entry for this slice.
11. Open follow-ups in PROJECT-STATE, one line each with the owner: FS-15 items 1 and 2 (WebKit and e2e in CI) go to CI-E2E; FS-04 item (a) sslmode verify-full; claude.ai Project instructions updated by Leo on 2026-12-03; G-08 two-step verification reported on by Leo for GitHub, Render, Neon and Cloudflare (2026-12-03), to be recorded in DECISION-GATE only by Leo's word.

Status document Code updates: `docs/PROJECT-STATE.md` (it is also the subject of the slice).

## Tasks

1. `docs/PROJECT-STATE.md` (items 1, 2, 3, 11): rewrite the opening paragraph so the current state comes first, keep the Apps Script history short and linked; set the FS-16 row to Done (PR #115, merge 0afa102); add FS-16-FIX Done (PR #119, merge 92dcbf0); record #117 and #110 (Code reads both PRs on GitHub and states only what they show; anything unclear becomes an open item); list the next slices in the agreed order; add the follow-ups list. Check: each item is findable by `grep` (`0afa102`, `92dcbf0`, `#117`, `#110`, `CI-E2E`, `M2`, `G-08`) and `npm run lint` passes.
2. `docs/STAGING.md` (items 4 to 9): add the Windows and sleeping-service notes to the bootstrap and first-load sections (a to e) and fix L3 step 4 plus any matching line of the FS-16 checklist to the D092 same-origin setup (f). Check: `grep` finds `PORT` in the bootstrap section, `RemoteSigned`, `npm.cmd`, `Visual C++`, `30 to 60 seconds`; L3 step 4 no longer names the API address for `VITE_API_BASE_URL`; the Settings table is unchanged unless it contradicts D092.
3. `docs/CHANGELOG.md` (item 10): one entry dated 2026-12-03 for DOCS-SYNC-01, in the style of the last entry. Check: one new line only.

Model plan: build sonnet (docs only); review sonnet (no authority document or code changes); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm test`, `npm run lint` (Prettier on docs), `npm run check:deps` exit 0.
- `git diff --name-only origin/main...HEAD` lists only files under `docs/`.
- CI green on the exact head. Nothing here is blocked in a cloud session; Leo's real Windows and staging steps are not re-run.

## Merge plan

- Branch: `claude/docs-sync-01`. Merge method: merge commit (D073, D084), never squash; delete the branch after. One PR; the loop merges after the Lead's APPROVED verdict on the exact head, with `Plan check: 11 of 11` in Code's result and `Request check: 11 of 11` in the verdict.
- Commit format: `DOCS-SYNC-01: <what changed>`, one commit per task 1 to 3.
- Release policy: no deploy.

Risk: normal
CI required: yes
Files in scope: docs/PROJECT-STATE.md, docs/STAGING.md, docs/CHANGELOG.md, docs/plan-docs-sync-01.md

APPROVED by Leo on 2026-12-03 (owner approval on Leo's delegation, with two added open items: the FS-16-FIX cold-start test and the iPhone test, recorded as not done).

## Status

Built 2026-12-03 in three commits (T1 to T3). `npm ci`, `npm run lint`, `npm run check:deps` and `npm test` exit 0. Diff limited to `docs/`. Open facts: none unclear; #117 and #110 are described as their PRs show.
