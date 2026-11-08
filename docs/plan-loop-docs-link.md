# Plan: loop-docs-link

Issue #39. Task ID for commits: `LOOP-DOCS-LINK`. This is not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

Add one line to `docs/README.md` that points readers to the Autopilot loop (the "Autopilot loop (github-loop)" section of `CLAUDE.md` and `.claude/skills/github-loop/SKILL.md`), and use it as the first live test of the loop in this repository. Documentation only: no application code, no configuration, no authority document (PERMISSIONS, DATA-MODEL, DECISIONS, BUSINESS-RULES).

## Tasks

1. Code adds one row to the "Working documents" table in `docs/README.md`: `Autopilot loop` linking to `../CLAUDE.md` (section "Autopilot loop (github-loop)") and `../.claude/skills/github-loop/SKILL.md`. Files: `docs/README.md`. Check: `git diff --stat origin/main...HEAD -- docs/README.md` shows one added line and no deletions.
2. Code records the slice in `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`, as CLAUDE.md requires for every slice (one line each, entry v0.43). Files: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: each file shows one added line.
3. Code runs `npm test` and the PR shows the result line. Files: none. Check: exit code 0.

Model plan: build sonnet; review sonnet (documentation only, expected score 0); fix sonnet (small documentation edits).

## Tests

- `npm test` from the repository root (archived Apps Script suite, dependency check, workspace tests) must exit 0. CI runs the same command plus lint, typecheck, build and `npm run test:db`; all checks on the head must be green.
- No new test is added: the change is one documentation link. The link target `.claude/skills/github-loop/SKILL.md` exists on `main`; Code confirms it with `ls`.

## Merge plan

- Branch: `claude/loop-docs-link`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Commit format: `LOOP-DOCS-LINK: <what changed>`, one commit per task.
- Merge conditions: an approved Lead verdict on the exact head, green checks on that head, and Leo's comment `OK i-merge #<PR>` on the PR, posted after the last push.
- Release policy: no deploy. Leo deploys by hand, and nothing here needs a deploy.
- Risk: normal
- CI required: yes
- Files in scope: docs/README.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-loop-docs-link.md

## Status

Approved by Leo on 2026-11-08 (issue #39). Built: one row in docs/README.md, one line each in PROJECT-STATE and CHANGELOG (entry v0.45, since v0.43 and v0.44 were already taken). `npm test` exit 0. Assumption: the issue named only `docs/README.md` and the plan file; `PROJECT-STATE.md` and `CHANGELOG.md` are added to the scope because CLAUDE.md requires both to be updated inside every slice.

APPROVED by Leo on 2026-11-08
