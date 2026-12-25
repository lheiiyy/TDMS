# Plan: fs-20b

Task ID for commits: `FS-20b` (every commit, the plan commit included). Issue #209. Repo confirmed: lheiiyy/tdms, started from updated `main` (ca223a5; FS-32 PR 2 of 2, PR #208). Phase 1 is this plan only; no other file is changed.

## Goal

Docs only. Record Leo's answers that close gates G-08 and G-09 (2026-12-25, Proxy chat) so FS-21 is no longer blocked by them. No code, schema, PERM id, dependency or secret. What G-08 and G-09 require is not changed; only the answer is recorded.

Request items (5):

1. `docs/DECISION-GATE.md`: G-08 and G-09 Status changes from open to "Answered 2026-12-25 (Leo)"; decision text and the history blocks stay; add the line that both are re-confirmed in the FS-33 gate (PLAN §13 item 9). Nothing is deleted.
2. `docs/DECISIONS.md`: add a new decision "G-08 and G-09 closed for FS-21 (2026-12-25, Leo)" with the facts, and "supersedes the open status in D082 context only; D082 itself is unchanged".
3. `docs/PLAN.md`: §6 row FS-21 keeps G-08, G-09 as dependencies and marks them answered (see the new decision); §15 item 5 and §13 item 9 say "answered 2026-12-25, re-confirm at FS-33".
4. `docs/PROJECT-STATE.md`: fix the stale FS-32 lines ("In review", "Recently merged", "Next slices", Slice status row): PR #208 merged, ca223a5, issue #206 done; "Next slices" names FS-21 (plan phase next).
5. `docs/CHANGELOG.md`: one entry. No other file changes.

Recorded facts (Leo, Fri 2026-12-25 Manila): G-08 "Oo, tapos na lahat": 2-step verification is on for GitHub, Render, Neon and Cloudflare, and a second admin or a written recovery path is in place. G-09: first "Hindi pa sigurado"; after the four-point explanation Leo wrote "G 09 ok" at 20:52 Manila. The four points: (1) only staging and dev exist, with no real personal data; (2) the production `DATABASE_URL` is set only by Leo in the Render settings, never in the repo, chat or any Claude routine; (3) the Lead, Code and night routines know staging only; (4) no connector (Drive, Sheets, Gmail, Cash Trail) is attached to a production database or file store.

**Conflict in the request, resolved in this plan (needs Leo's attention):** the request says "last is D092, add D093". That is stale. `docs/DECISIONS.md` already holds D093 (CD-01 sender of reset mail) and D094 (permission matrix, G-06), and its rules line says "New decisions continue from D095". Reusing D093 would corrupt history. This plan uses **D095** and writes D095 wherever the request says D093 (DECISION-GATE, PLAN, CHANGELOG, PROJECT-STATE). If Leo wants another number, the reply to this plan says so.

Out of scope: any change to what G-08 or G-09 require; G-07 and the FS-33 gate content; FS-21 itself (its own plan and OK); any archive text.

## Tasks

Order and commits (each commit starts with `FS-20b`; no PERM or RULE ids apply):

1. `docs/DECISIONS.md`: add D095 after D094 (same table format); the "Rules for this file" line stays "continue from D096" after the add (edit that one number). Check: the table renders, D093 and D094 are untouched. Commit `FS-20b: D095 closes G-08 and G-09 for FS-21`.
2. `docs/DECISION-GATE.md`: G-08 and G-09 headings and Status lines (lines near 141 and 160) change "open" to "Answered 2026-12-25 (Leo, D095)" and add "Re-confirmed in the FS-33 gate (PLAN §13 item 9)". The summary table rows for G-08 and G-09 (near 229 and 230, 2026-10-08 history) get no change except one appended pointer to D095 if the row is the live one; the history `<details>` blocks stay byte for byte. Check: `git diff` shows no deleted history line. Commit `FS-20b: record G-08 and G-09 answers in DECISION-GATE`.
3. `docs/PLAN.md`: §6 FS-21 row, §13 item 9, §15 item 5 (and the §15 item 14(d) mention "blocked by G-08 and G-09" is updated to "answered, D095"). Check: wording still says re-confirm at FS-33. Commit `FS-20b: PLAN marks G-08 and G-09 answered`.
4. `docs/PROJECT-STATE.md`: top paragraphs ("In review" removed or set to none, "Recently merged" gains FS-32 PR 2 of 2 (PR #208, ca223a5) and FS-20b once merged, "Next slices" names FS-21), FS-32 Slice status row set to its done state (issue #206 done), a new FS-20b row and paragraph. `docs/CHANGELOG.md`: one dated entry. Commit `FS-20b: status documents and changelog`.
5. `docs/plan-fs-20b.md` stays in the PR as the plan record.

Model plan: build sonnet; review opus (risk paths: authority documents DECISION-GATE, DECISIONS, PLAN); fix sonnet, opus on a second attempt

## Tests

- `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:deps` and `npm run lint:layers` exit 0, or unchanged from main (docs-only diff, so no new failures expected).
- `git diff --stat origin/main...HEAD` lists docs files only; `git diff --summary` shows no mode 100755 added.
- History check: `git diff` on DECISION-GATE and DECISIONS has no removed line except the changed Status lines and the one "continue from" number.
- Consistency check by grep: every "G-08" and "G-09" mention in PLAN, DECISION-GATE and PROJECT-STATE agrees (answered 2026-12-25, D095, re-confirm at FS-33); D095 is cited by the same number everywhere; links resolve.
- CI `test` and `e2e` green on the exact head.
- Cannot run in a cloud session: none.

## Merge plan

Branch `claude/fs-20b`; one PR; merge method: merge commit (not squash); every commit starts with `FS-20b`. Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, then Leo's proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Code does not merge a Risk: high PR. Review must state what was checked: no wording that weakens G-08 or G-09, history kept, numbers and links consistent.
Commits: `FS-20b: ...` (matches `commit_ref_pattern`).
Release policy: no deploy

Risk: high
CI required: yes
Files in scope: docs/DECISION-GATE.md, docs/DECISIONS.md, docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-20b.md

## Readiness

Repo access, labels, CI and merge method READY (readiness.py). Secrets, hosting, database, connectors, external APIs and costs: NOT REQUIRED (docs only). Owner checklist: (1) confirm D095 instead of D093 (see Goal); (2) after the PR, the proxy audit and the Proxy merge as Rules v2 says.

## Status

Approved by lheiiyy (Proxy audit) on 2026-12-25 with D095. Built; awaiting review.

APPROVED by lheiiyy on 2026-12-25
