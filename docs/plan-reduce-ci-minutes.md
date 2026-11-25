# Plan: reduce CI minutes

Issue #107. Task ID for commits: `LOOP-CI-MIN`. Not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Decision source: Leo, 2026-11-20 (option 1, reduce CI), confirmed by his CONTINUE of 2026-11-25 after FS-14 PR 3 (#108) and PR 4 (#110) merged; `main` is at 2c58771.

## Goal

Cut the GitHub Actions minutes that CI uses. Facts from the issue (checked 2026-11-20): 1,801 of 2,000 included minutes used (90%) with 11 days left in the cycle; about 1,270 workflow runs this month. Cause: `ci.yml` runs on `push` (every branch) and on `pull_request`, so every push to a PR branch runs the full job (about 4 minutes) twice. The Loop fire workflow is about 10 seconds a run and is not the problem.

Required behaviour: (1) triggers become `push` with `branches: [main]` plus `pull_request` with no branch filter; (2) a `concurrency` group per workflow and ref, `cancel-in-progress` true only for `pull_request` events, so a newer push to a PR branch cancels the older run and a `main` run is never cancelled; (3) every job, step, name and permission stays exactly as it is, including the job name `test`; (4) the merge gates are confirmed read only to need no separate `push` run; (5) the decision is recorded as D091.

Read-only gate check done by the Lead (item 4): `loop_gh.py` `checks_on` (line 457) reads `repos/<repo>/commits/<sha>/check-runs` of the PR head commit, and `cmd_merge` fails only on a failing or pending run (and, when `CI required: yes`, on no run at all). Neither depends on the run's event, so the `pull_request` run on the exact head satisfies the gate. No gate needs the push run, so there is no BLOCKED item. The gates are not changed.

Out of scope: application code, dependencies, the Loop fire workflow, any other workflow or CI step, branch protection settings, Render and hosting, the loop scripts.

## Tasks

1. Code edits only the `on:` block of `.github/workflows/ci.yml` (`push: branches: [main]`, `pull_request:`) and adds a top-level `concurrency` block: `group: ci-${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. Check: `git diff` shows only those lines; the file parses as YAML (`python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml'))"`); `jobs.test` and its steps are byte-identical to `main`.
2. Code adds D091 to `docs/DECISIONS.md` (table row after D090, a full entry after D090's, and the "New decisions continue from" line moved to D092): reason, the numbers above, the new triggers, the cancel rule, and the note that `loop_gh.py` reads the head commit's check runs, not a push run. Check: the entry exists and cites the issue.
3. Code adds one line to `docs/CHANGELOG.md` (dated 2026-11-25 or the build day) and one open item to `docs/PROJECT-STATE.md`: Leo sets a $0 Actions budget himself in GitHub billing if he wants a hard stop; the minutes cycle resets on December 1. Check: one added entry in each.

Model plan: build sonnet (one workflow edit and docs); review opus (hard stop: risk path `.github/**`); fix sonnet, opus on a second attempt.

## Tests

- Run locally, once, before the single push (Actions minutes are low): `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps` exit 0. `npm run test:db` is not needed (no database change).
- The workflow file is valid YAML (command in task 1) and `git diff origin/main...HEAD --stat` lists only files in scope.
- Cannot run in a cloud session: the live effect of the triggers. The first proof is the PR itself: exactly one CI run (event `pull_request`) on the exact head, green; the `push` run on `main` appears after Leo's merge. A superseded run cancelling is seen on the first later push to a PR branch.

## Merge plan

- Branch: `claude/reduce-ci-minutes`. Merge method: merge commit (D073/D084), never squash; delete the branch after the merge.
- Commit format: `LOOP-CI-MIN: <what changed>`, one commit per task; the plan commit cites it too. One push only.
- Merge conditions: an approved Opus verdict on the exact head with `Request check: N of N`, green CI on that head (one run, not two), and Leo's proxy audit `PASS`. This change is high risk (`.github/**`, a CI gate), so Leo taps Merge himself, then replies `CONTINUE: merged`; the Code task does not merge it.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: .github/workflows/ci.yml, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-reduce-ci-minutes.md

## Readiness

| Item | Status | Note |
|---|---|---|
| Repository access, labels, loop skill, issue form, CI workflows, merge method, 0 open PRs | READY | readiness.py, 2026-11-25 |
| FS-14 PR 3 and PR 4 merged (the wait in #107) | READY | per Leo's CONTINUE; `main` at 2c58771 |
| Merge gates need no `push` run | READY | `loop_gh.py` line 457, read only; see Goal |
| Rulesets / branch protection | UNVERIFIED | private repo on free plan; `loop_gh.py merge` is the only gate, which is why the gates stay |
| Actions budget hard stop | NEEDS SETUP | only Leo can set a $0 budget in GitHub billing; optional |

Owner checklist: (1) reply `APPROVED` or `REVISE: <notes>`; (2) after Code's result and the Opus verdict, run your proxy audit; (3) tap Merge on the PR and reply `CONTINUE: merged`; (4) optional: set the $0 Actions budget in GitHub billing.

## Status

Plan written 2026-11-25 by the Lead (turn 3). Assumption: D091 is the next free number (D090 is the last row; the table says "continue from D091").

APPROVED by lheiiyy on 2026-11-25
