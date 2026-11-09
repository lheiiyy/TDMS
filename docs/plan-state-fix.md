# Plan: state-fix

Issue #43. Task ID for commits: `LOOP-STATE-FIX`. This is not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

`docs/PROJECT-STATE.md` still carries a stale "Next task" (slice 1-004, Apps Script, retired by D079) and marks FS-01, FS-02 and FS-03 as "PR open" although PRs #34, #35 and #37 are merged. Rewrite it so the current state matches `docs/PLAN.md`: FS-01 to FS-03 done, FS-04 blocked (hosting choice and account owner), FS-05 and FS-06 ready. Documentation only: no code, no config, no `.github/`, no `docs/PLAN.md`, no `docs/DECISIONS.md`, no authority document.

## 1. Business plan

- Problem: a reader (Leo, Lead, Code) who opens PROJECT-STATE gets the wrong next step.
- Users: Leo (owner); Lead and Code tasks.
- Value: one true status page; the Lead no longer plans from retired work.
- Scope: fix the stale "Next task" paragraphs and the "PR open" markers for FS-01..FS-03; mark retired Apps Script work as history, not current; add one CHANGELOG line (v0.47, the next free number).
- Out of scope: everything in the Goal list above; no change to history paragraphs beyond the markers; nothing is deleted.
- Success: a reader sees FS-05 and FS-06 as the next ready slices and FS-04 as blocked, with no retired item shown as current.
- Risks: wrongly editing history (mitigated: only the status markers and the two "Next task" statements change); a status claim that disagrees with PLAN (mitigated: Code copies the blocker and readiness wording from PLAN §9 rows FS-04..FS-06).
- Effort: S.

## 2. Architecture

Docs only. No component, data flow, schema, integration or migration. Decision: PLAN.md stays the source for phase status and PROJECT-STATE only reflects it (CLAUDE.md map: STATUS vs PLAN).

## 3. Tasks (task breakdown)

1. Code edits `docs/PROJECT-STATE.md`: (a) in the direction-change paragraph, change "(2026-11-07, PR open)" for FS-01, FS-02 and FS-03 to merged (PRs #34, #35, #37) and replace its "Next task" sentence with: FS-01..FS-03 done; FS-04 blocked by the hosting choice and the account owner; FS-05 and FS-06 ready (no new decision); G-08 and G-09 before FS-21; (b) in the old Apps Script history, relabel the 1-004 "Next task" (Leo merges the 1-004 PR 1, dev push, `runPortContracts`) as retired history (D079), not current. Files: `docs/PROJECT-STATE.md`. Check: `git diff --stat` shows only this file; `grep -n "Next task" docs/PROJECT-STATE.md` shows exactly one current statement and it names FS-04, FS-05, FS-06.
2. Code adds one CHANGELOG line `- 2026-11-09 v0.47 — Slice LOOP-STATE-FIX (docs only; issue #43): ...`. Files: `docs/CHANGELOG.md`. Check: `git diff` shows one added line, no deletions.
3. Code runs `npm test` and the PR shows the result line. Files: none. Check: exit code 0.

Model plan: build sonnet; review sonnet (documentation only, expected score 0); fix sonnet, opus on a second attempt.

## 4. Tests (test plan)

- `npm test` from the repository root must exit 0 (legacy suite, dependency check, workspace tests). CI also runs lint, typecheck, build and `npm run test:db`; all checks on the head must be green.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- No new test: text change only. Nothing here is blocked in a cloud session.

## 5. Merge plan

- Branch: `claude/state-fix`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Commit format: `LOOP-STATE-FIX: <what changed>`, one commit per task.
- Merge conditions: an approved Lead verdict on the exact head, green checks on that head, and Leo's comment `OK i-merge #<PR>` on the PR, posted after the last push.
- Release policy: no deploy.
- Risk: normal
- CI required: yes
- Files in scope: docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-state-fix.md

## 6. Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | same path as #39 and #41 |
| CI (Postgres 16 service) | READY | unchanged |
| Secrets, hosting, database, migrations, external APIs | NOT REQUIRED | docs only |
| Browser tests | NOT REQUIRED | no UI change |
| FS-04 hosting choice | BLOCKED (not this slice) | only described, not resolved |

Owner checklist: reply `APPROVED`; after review comment `OK i-merge #<PR>` on the PR.

## Status

Built 2026-11-09: PROJECT-STATE and CHANGELOG updated. `npm test` exit 0 (see PR).

APPROVED by lheiiyy on 2026-11-09
