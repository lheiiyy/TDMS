# Plan: docs-sync

Issue #45. Task ID for commits: `TDMS-DOCS-SYNC`. This is not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity checked: lheiiyy/tdms.

## Goal

Bring the docs in line with the current state and Leo's decisions of 2026-11-10/11, and delete three merged remote branches. Docs and branch cleanup only. Out of scope: code, config, schema, `.github/`, `apps/`, `packages/`, `db/`, `tools/`.

Branch check already run by the Lead on `origin/main`: `docs/baseline-v1` 0 ahead, `docs/gate-answers-2` 0 ahead, `feat/tdms-0-001-bootstrap` 0 ahead. Code repeats it right before deleting.

## Tasks

1. `docs/PROJECT-STATE.md`: mark TDMS-LOOP-SETUP (#36), LOOP-RISK-PATHS (#38), LOOP-DOCS-LINK (#40) and LOOP-MERGE-FIRE (#42) as merged; remove ORM (D081) and hosting (item 2) from "Open for Leo"; record Leo's approval of the status dashboard spec on 2026-11-11 (branch `claude/status-dashboard-spec`, `docs/design-status-dashboard.md`); next task order TDMS-STATUS-DASH, FS-06, FS-05, FS-04, FS-07. Check: the lines exist and only those facts changed.
2. `docs/DECISIONS.md`: add D082 (next free; the file says "continue from D081") with Leo's five decisions: free-tier staging and pilot (Cloudflare Pages web, Render free API in Singapore, Neon free PostgreSQL in Singapore, R2 later, PHP 0/month, Vercel Hobby rejected for non-commercial-only terms); standard PostgreSQL only, connected only via `DATABASE_URL` with `sslmode=require`, no Neon-specific features or drivers; account owner is Leo's personal Gmail with 2-step, moved to a company account before any employee data; pilot is Training Department users only, real work data but no employee or trainee personal information, CAPAR "person responsible" entered as a position (data-entry guidance, no schema change); backups on Neon's 6-hour restore, with a nightly encrypted `pg_dump` to R2 as its own slice required before the pilot. Update the "New decisions continue from" lines to D083. Then `docs/PLAN.md` §7 (hosting) and §10 (open decisions) point to D082, and the FS-04 row is no longer blocked. Check: D082 present; `grep D082 docs/PLAN.md` hits §7 and §10; FS-04 "Blocked by" cleared.
3. `docs/PLAN.md` (Leo's pick A): in the FS-05 row replace "an error row is written for a failed request" with "a failed request is logged as a structured error with its request id"; add the `error_log` row check to the FS-08 acceptance (FS-08 creates the table). Check: old phrase gone, new phrase present, FS-08 acceptance names `error_log`.
4. `docs/DECISION-GATE.md`, PLAN §10 item 5 and §13 item 9: restate G-08 (a second admin or a written recovery path, with 2-step verification for GitHub, Render, Neon and Cloudflare) and G-09 (no Claude connector, Claude Code session or Autopilot run can reach a database or file store holding real personal data; production secrets only in host settings) for the new stack. The old Google text stays as history. Both stay open, due before FS-21. Check: both gates read as above and the old text is kept under a history heading.
5. `docs/CHANGELOG.md`: one line at the next free entry (v0.48 unless a newer one exists; Code checks the last line first). Then Code deletes the three remote branches only after the 0-ahead check passes again (`git rev-list --count origin/main..origin/<branch>`, then the GitHub REST ref delete). Check: the three refs return 404 and the counts are in the report.

Model plan: build sonnet (docs only); review opus (hard stop: `docs/DECISIONS.md` is an authority document); fix sonnet, opus on a second attempt.

## Tests

- `npm test` from the repository root exits 0 (no code changes, so it must match main).
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Branch cleanup: the 0-ahead counts shown, then the three refs gone. Nothing here is blocked in a cloud session.

## Merge plan

- Branch: `claude/docs-sync`. Merge method: merge commit (D073), never squash; delete the branch after.
- Commit format: `TDMS-DOCS-SYNC: <what changed>`, one commit per task 1 to 5.
- Merge conditions: an approved Opus verdict on the exact head, green checks, and Leo's `OK i-merge #<PR>`. High risk because `docs/DECISIONS.md` is an authority document, so Leo merges it himself.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: docs/PROJECT-STATE.md, docs/DECISIONS.md, docs/PLAN.md, docs/DECISION-GATE.md, docs/CHANGELOG.md, docs/plan-docs-sync.md

## Status

Plan written 2026-11-11 by the Lead.

Built 2026-11-11 by Code. `npm test` exit 0. Branch check: docs/baseline-v1, docs/gate-answers-2, feat/tdms-0-001-bootstrap each 0 ahead of origin/main. Deviation: the plan's "PLAN §10" open decisions are in PLAN §15 (§10 is platform choices), so §15 was edited. Tasks 3 and 4 share one commit (both edit PLAN.md).

APPROVED by lheiiyy on 2026-11-11 Branch deletion NOT done: the REST ref delete was refused (permission), so the three branches still exist on origin and Leo deletes them by hand.
