# Plan: auto-merge

Issue #53. Task ID for commits: `LOOP-AUTO-MERGE`. Not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Decision source: Leo, 2026-11-12 22:00, recorded in issue #53.

## Goal

Switch off the per-PR merge phrase (`merge_phrase: null`) so that a Risk: normal PR is merged by Code after the Lead's APPROVED verdict on the exact head, green CI and every gate of `loop_gh.py merge-check`. A Risk: high PR still waits for Leo's own Merge tap. Reason: a phrase posted by Leo's Claude proxy session always carries an attribution footer and never matches the exact phrase; loosening the match would let any Claude task approve its own merge, so the phrase is turned off and the existing gates stay.

Out of scope: the loop scripts, workflows, `risk_paths`, any code, and every other key in `.github/github-loop.json`.

## Tasks

1. Code sets `"merge_phrase": null` in `.github/github-loop.json` and changes nothing else in the file. Check: the JSON parses (`python3 -m json.tool`), the loop's config loader (`python3 .claude/skills/github-loop/scripts/config.py`) accepts it, and `git diff` of the file is one line.
2. Code adds D084 to `docs/DECISIONS.md` (table row after D083, a full entry after D080's, and the "New decisions continue from" line moved to D085), amending D073: a Risk: normal PR is merged by Code (merge commit, never squash) after the Lead's APPROVED verdict on the exact head, green CI and every `merge-check` gate; no owner phrase is needed. Because `merge-check` does not enforce the D083 cross-audit lines, D084 also says: before merging a Risk: normal PR, Code confirms that its own phase 2 result carries `Plan check: N of N request items covered` and that the Lead's verdict on the exact head carries `Request check: N of N items done`; if either is missing or short, Code posts a CONTINUE question and does not merge. A Risk: high PR waits for Leo's own Merge tap. Leo's Claude proxy session audits every plan and PR and may post APPROVED, REVISE or CONTINUE; it never merges. Leo restores the phrase at any time by setting `merge_phrase` back to `"OK i-merge #{n}"`. Check: the entry exists and cites D073.
3. Code updates only the three D073 lines of `CLAUDE.md` (the "Working with Leo" merge bullet, the "Builder merges on Leo's word (D073)" bullet in Batch approval, and the Autopilot loop paragraph) to match D084, including the same D083 line check before a normal-risk merge (Plan check and Request check, N of N; otherwise a CONTINUE question and no merge). Every other rule stays, including: never push to `main`, merge commit only, no merge of a PR touching the LIVE deploy without a dated backup, Risk: high merged by Leo. Check: `git diff CLAUDE.md` touches only those three lines.
4. Code records the slice in `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` (one entry each, next free number v0.51 unless another entry landed first). Check: one added entry in each.

Model plan: build sonnet (docs and one JSON key, no code); review opus (hard stop: risk paths `.github/**` and `CLAUDE.md`); fix sonnet, opus on a second attempt.

## Tests

- `npm test` exits 0 from the repository root (the change is docs and one JSON key, so this is a regression check).
- JSON validity and config acceptance as in task 1.
- `git diff origin/main...HEAD --stat` lists only the files in scope.
- Cannot run in a cloud session: the live effect of `merge_phrase: null`. The first proof is the next Risk: normal PR, whose `loop_gh.py merge` must pass without exit 10.

## Merge plan

- Branch: `claude/auto-merge`. Merge method: merge commit (D073/D084), never squash; delete the branch after the merge.
- Commit format: `LOOP-AUTO-MERGE: <what changed>`, one commit per task; the plan commit cites it too.
- Merge conditions: an approved Opus verdict on the exact head and green checks on that head. This change is high risk (`.github/**`, `CLAUDE.md`), so Leo taps Merge himself, then replies `CONTINUE: merged`; the Code task does not merge it. Leo's proxy session audit (PASS or FIX) comes before his tap.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: .github/github-loop.json, docs/DECISIONS.md, CLAUDE.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-auto-merge.md

## Readiness

| Item | Status | Note |
|---|---|---|
| Repository access, labels, loop skill, CI workflows, merge method | READY | readiness.py, 2026-11-13 |
| Rulesets / branch protection | UNVERIFIED | private repo on free plan; `loop_gh.py merge` is the only gate, which is why the gates must stay |
| Merge gate | NEEDS SETUP | after this merges, the phrase gate is off; `merge-check` enforces verdict head, green CI, scope and commit refs only. `Plan check` and `Request check` (D083) are enforced by instruction only (D084 and CLAUDE.md), not by `merge-check` |

Owner checklist: (1) reply `APPROVED` or `REVISE: <notes>`; (2) after Code's result and the Opus verdict, run your proxy audit; (3) tap Merge on the PR and reply `CONTINUE: merged`.

## Status

Plan written 2026-11-13 by the Lead; revised 2026-11-13 (round 1) for the D083 line check. Assumption: D084 is the next free number (D083 is the last row; the table says "continue from D084").

Built 2026-11-13 by Code (T1 to T4, one commit each). Results: `npm test` exit 0; JSON valid and `config.load` returns `merge_phrase` None; `git diff` of the JSON is one line. Deviation: CLAUDE.md changed 4 lines, not 3, because the "Inside a slice" bullet (line 27) also stated the D073 phrase rule and would contradict D084.

APPROVED by Leo on 2026-11-13
