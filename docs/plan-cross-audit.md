# Plan: cross-audit

Issue #49. Task ID for commits: `LOOP-CROSS-AUDIT` (every commit, including the plan commit). Not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

Make the Lead and Code check each other on every slice. The Lead already reviews every PR head, but #45 and #47 showed three gaps: Code never checks the plan against the request; the Lead approved a head while CI was still running; high-risk reviews ran on sonnet ("wanted opus; ran inline"). Four rules go into the "Autopilot loop (github-loop)" section of `CLAUDE.md` (project rules, so the vendored skill stays untouched).

Out of scope: `.claude/skills/github-loop/`, workflows, `.github/github-loop.json`, `merge_phrase`, any code, any test. Risk note: the rules bind the Lead and Code by instruction only; the vendored `check_plan.py`, `verdict` and `merge` scripts do not enforce them (no code change is allowed here).

## Tasks

1. **Code adds the four rules to `CLAUDE.md`**, inside "Autopilot loop (github-loop)", with the wording of issue #49 items 1 to 4: (1) before building, Code compares the approved plan with the issue request item by item; a missed, added or contradicted item means no build and a CONTINUE question naming the item; every phase 2 result carries `Plan check: N of N request items covered`. (2) Every Lead verdict runs the PR tests fresh, confirms CI is green on the exact head (no `VERDICT: APPROVED` while a check is pending or failing: wait or request changes), lists each request item with the file where it is done, and carries `Request check: N of N items done`. (3) Before merging, Code checks that the verdict names the exact head and carries a `Request check` line with N of N; if not, Code posts a CONTINUE question to the Lead and does not merge. (4) For Risk: high, before Leo's own Merge tap, Leo's Claude proxy session (Opus) audits the PR independently and posts `PASS` or `FIX` on the issue. Files: `CLAUDE.md`. Check: `grep -c "Plan check\|Request check" CLAUDE.md` is at least 2; the four rules are numbered 1 to 4; `git diff` shows hunks only in the Autopilot section.
2. **Code records the decision in `docs/DECISIONS.md`** as D083 (next free number; the line "New decisions continue from D083" moves to D084). Decider: Leo, 2026-11-12; reason: the gaps seen in #45 and #47; it adds to, and does not supersede, D071 and D073. Files: `docs/DECISIONS.md`. Check: D083 appears as an entry and the continuation line says D084.
3. **Code updates `docs/PROJECT-STATE.md`** with one line for LOOP-CROSS-AUDIT, in the style of the LOOP-MERGE-FIRE line (merged status left for Leo's Merge). Files: `docs/PROJECT-STATE.md`. Check: one added line.
4. **Code adds `docs/CHANGELOG.md` entry v0.49** (next free; v0.48 is the last). Files: `docs/CHANGELOG.md`. Check: one added line.

One commit per task, each starting `LOOP-CROSS-AUDIT:`. Rule 1 applies to this very slice: Code compares this plan with the five request items of issue #49 before building.

Model plan: build sonnet (docs only; raised from haiku because the text is an authority document); review opus (hard stop, Risk: high); fix sonnet, opus on a second attempt

## Tests

- `npm test` (legacy suite, dependency check, loop router tests, workspaces) exits 0 on the head. No new tests: the change is text only.
- `git diff origin/main...HEAD --stat` lists only the five files in scope.
- Reviewer check (rule 2 applied to itself): the verdict lists request items 1 to 5 with the file for each, and CI is green on the exact head.
- Cannot run in a cloud session: Leo's Opus proxy audit (rule 4); Leo runs it before the Merge tap.

## Merge plan

- Branch: `claude/cross-audit`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Merge conditions: an approved Opus verdict on the exact head with `Request check: 5 of 5 items done`, green checks on that head, and Leo's Opus proxy audit `PASS`. Risk is high, so Leo taps Merge himself, then writes `CONTINUE: merged` on the issue; the Code task does not merge.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: CLAUDE.md, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-cross-audit.md

Readiness: repository, labels, skill, CI (2 workflows) and merge commits are READY; branch protection is NOT REQUIRED (free private repo; `loop_gh.py merge` is the gate); deploy, database and hosting are NOT REQUIRED (docs only); Leo's Opus proxy session (rule 4) is UNVERIFIED because it lives outside the repository.

Owner checklist:
- [ ] Reply `APPROVED` on issue #49.
- [ ] After Code's PR: run the Opus proxy audit and post `PASS` or `FIX` on the issue, then tap Merge and write `CONTINUE: merged`.

## Status

Plan written 2026-11-12 by the Lead. Assumption: the Opus audit in rule 4 is a manual step by Leo; no script enforces it or the two report lines.

APPROVED by lheiiyy on 2026-11-12

Build 2026-11-12: T1 to T4 done (CLAUDE.md, DECISIONS D083, PROJECT-STATE, CHANGELOG v0.49). `npm test` exit 0. Diff touches only the five files in scope. Opus proxy audit (rule 4) is still Leo's manual step.
