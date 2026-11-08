# Plan: loop-merge-fire

Issue #41. Task ID for commits: `LOOP-MERGE-FIRE`. This is not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

Make the owner's merge phrase (`merge_phrase` in `.github/github-loop.json`, now `OK i-merge #{n}`) start the Code task when Leo comments it on the PR or on its Autopilot issue, so a merge no longer waits for the 6-hour backup run.

Root cause (PR #40, 2026-11-08 16:05 UTC): the Loop fire run ended "nothing to fire". `route_comment()` in `.claude/skills/github-loop/scripts/route_event.py` returns `[]` for every comment on a PR, and the merge phrase is not in `KEYWORD_ROLES`.

Out of scope: `loop_gh.py` and the merge gate (the fire only starts Code; the gate still decides, D073), `.github/workflows/loop-fire.yml` (its `issue_comment` trigger already runs on PR comments), `.github/github-loop.json`, `CLAUDE.md`, and every other event row.

## Tasks

1. Code writes the tests first: `.claude/skills/github-loop/evals/test_route_event.py` (stdlib `unittest`, table-driven, calls `route()` with fixture payloads, config passed in). Cases: (a) owner, exact phrase for PR N, comment on PR N -> `["code"]`; (b) same with surrounding whitespace or a trailing newline -> `["code"]` (the gate compares the stripped comment); (c) on a PR, phrase naming another number, `#400` for PR 40, or `#040` -> `[]`; (d) comment on an Autopilot issue naming any PR number -> `["code"]`; (e) same on an issue that is not an Autopilot request -> `[]`; (f) commenter not the owner, or PR/issue author not the owner -> `[]`; (g) phrase with other text before or after, or in lower case -> `[]`; (h) `merge_phrase` unset in the settings -> `[]`; a custom phrase such as `Ship it #{n}` works (proves the phrase is read from settings, not hardcoded); (i) action other than `created` -> `[]`; (j) settings file unreadable or invalid -> `[]` with a message on stderr, no crash; (k) regression: every existing row (`APPROVED`, `REVISE:`, `CONTINUE:`, the three header rows) is unchanged, and any other PR comment (for example `APPROVED` on a PR) still routes to nobody. Files: `.claude/skills/github-loop/evals/test_route_event.py`. Check: run on unchanged `route_event.py`, cases (a), (b) and (d) fail, the rest pass.
2. Code adds merge-phrase routing to `route_comment()` in `.claude/skills/github-loop/scripts/route_event.py`. The phrase comes from the settings (`config.load()`, read once per run). On a PR comment, `body.strip()` must equal the phrase with `{n}` replaced by the PR number (the same test as `merge_phrase_given` in `loop_gh.py`). On an Autopilot issue comment, the stripped body must match the phrase with `{n}` as a positive integer. Both need the owner as comment author and as PR or issue author. Result `["code"]`. No comment text is printed or passed on (events.md, security section). Files: `.claude/skills/github-loop/scripts/route_event.py`. Check: the task 1 tests all pass; `git diff` shows no change to `route_issue`, `KEYWORD_ROLES` or `HEADER_ROLES`.
3. Code updates the routing table in `.claude/skills/github-loop/references/events.md`: a new row for the merge phrase (Code), the "a comment on a PR" exception in the last row, and the sentence that names `evals/test_route_event.py`. Files: `.claude/skills/github-loop/references/events.md`. Check: the table matches the tests, case by case.
4. Code wires the tests into CI: one script `test:loop` in `package.json` (`python3 -m unittest discover -s .claude/skills/github-loop/evals -p "test_*.py"`), added to the `test` script. No dependency is added. Files: `package.json`. Check: `npm test` runs the new tests and exits 0; CI runs `npm test` already, so no workflow change.
5. Code records the slice in `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` (one line each, next free entry number; check the last entry first). Files: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: one added line in each.

Model plan: build opus (sensitive code: the loop's own router); review opus (hard stop, risk path `.claude/skills/github-loop/scripts/route_event.py`); fix opus.

## Tests

- New: `.claude/skills/github-loop/evals/test_route_event.py`, run by `python3 -m unittest` and, after task 4, by `npm test`. "Tests pass" means exit 0 with every case in task 1 green.
- `npm test` from the repository root exits 0 (legacy suite, dependency check, tools, workspaces, new router tests). CI also runs lint, typecheck, build and `npm run test:db`; every check on the head must be green.
- Cannot run in a cloud session: a real GitHub `issue_comment` event. After the merge, the first live proof is the next merge phrase Leo comments on a PR: its Loop fire run must show "Fire the roles" as run, not skipped. Until this PR is merged, Leo fires the Code task by hand.

## Merge plan

- Branch: `claude/loop-merge-fire`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Commit format: `LOOP-MERGE-FIRE: <what changed>`, one commit per task.
- Merge conditions: an approved Opus verdict on the exact head and green checks on that head. This change is high risk, so Leo merges it himself (Merge tap on GitHub, then `CONTINUE: merged` on the issue); the Code task does not merge it.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: .claude/skills/github-loop/scripts/route_event.py, .claude/skills/github-loop/evals/test_route_event.py, .claude/skills/github-loop/references/events.md, package.json, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-loop-merge-fire.md

## Status

Plan written 2026-11-08 by the Lead. Assumption flagged for Leo: `package.json` and the new `evals/` test file are added to the scope you listed (issue #41 named "its test file" and not `package.json`); task 4 is what makes CI guard the router, and it can be dropped with `REVISE:` at the cost of a router test nobody runs automatically.

APPROVED by Leo on 2026-11-08

Build result (2026-11-08): T1-T5 done. `python3 -m unittest discover -s .claude/skills/github-loop/evals -p "test_*.py"`: 20 tests OK. Red run on the unchanged router: 12 subtests failed (cases a, b, d, and the positive part of h, which cannot pass before the feature). Decision: unreadable settings switch off only the merge-phrase row. `npm test` not run in full here (no node_modules); CI runs it.
