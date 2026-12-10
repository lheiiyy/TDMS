# Plan: loop-ci-wait

Issue #142. Task ID for commits: `LOOP-CI-WAIT`. A fix of the github-loop itself, not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). One PR.

## Goal

A Lead review must never stall on a pending check. Seen on #134, #139 and #141: Code posts READY while CI is `in_progress`, the Lead refuses APPROVED (D083, correct), ends the run with `code-working` still set, no event wakes the Lead when CI finishes, and every later fire reads the issue as claimed ("No new work.") until the claim goes stale (about 15 hours).

Request items (5): (1) wait for CI on the exact head before the verdict; (2) after the bound, release `code-working`, keep `to-review`, post one comment, no verdict; (3) a later run picks up `to-review` with no claim and no verdict on the head; (4) D083 and the merge gate stay unchanged; (5) tests for the helper and the triage case, plus docs.

Finding for item 3: `triage.py` already does it. `loop_guard.py` (the `to-review` branch) returns `review` work when the latest Code result has no later verdict and `code-working` is absent. So no change to `triage.py` or `loop_guard.py` decision logic; task 4 proves it with a test. The one guard change is that the new CI-pending note must not count as an agent reply (task 2).

Out of scope: `.github/workflows` (no new event), the Code routine rules, `loop_gh.py merge` and `merge-check` gates (exit 6 unchanged), D083 wording, `apps/`, `packages/`, dependencies, `LOOP_ACTIVE`.

## Tasks

1. Code writes the tests first in `.claude/skills/github-loop/evals/test_ci_wait.py` (stdlib `unittest`, fixture directory, no network). Cases: all checks green and status success -> exit 0 `ready`; any failed check -> exit 0 `failed` (the Lead then reviews and requests changes); any check `queued` or `in_progress` -> `pending`; combined status `pending` with no check runs -> `pending`; no checks and no statuses at all -> `none` (treated as nothing to wait for only when the plan says `CI required: no`; otherwise `pending`); the bound reached with a pending check -> exit 4; head mismatch (PR head differs from `--head`) -> exit 1. Files: `.claude/skills/github-loop/evals/test_ci_wait.py`. Check: run before task 2, every case fails; after task 2, all pass.
2. Code adds `loop_gh.py ci-wait --repo --issue --pr --head [--max-minutes 15] [--interval 60] [--fixtures DIR]` in `.claude/skills/github-loop/scripts/loop_gh.py`. It reads the PR head, refuses a head that differs from `--head`, then calls the existing `checks_on()` in a bounded loop (sleep between reads; `--max-minutes` is capped at 15) and prints one JSON line with `state: ready|failed|pending|none` and the check names. Exit 0 for `ready`, `failed` and `none`; exit 4 when the bound is reached while pending. It reads only; it never changes labels. The same task adds `ci-pending` to `TYPES` in `check_reply.py` and to `NOT_REPLIES` in `loop_guard.py`, so the note is not read as an agent reply. Files: `loop_gh.py`, `check_reply.py`, `loop_guard.py` (all under `.claude/skills/github-loop/scripts/`). Check: task 1 tests pass; `git diff` shows `cmd_merge`, `merge-check`, and the D083 text unchanged.
3. Code adds `loop_gh.py release-ci --repo --issue --pr --head --turn --from lead --session <model>`: it posts one comment `<!-- loop:v1 from=lead type=ci-pending phase=2 pr=<N> head=<sha> turn=<n> -->` saying CI was still pending on that exact head and that a later run will review (no verdict, no `Model:` line needed beyond the usual one), removes `code-working`, and adds `to-review` (kept if present). A second call for the same head posts nothing new (idempotent, like `hold`). It refuses to run when a verdict for that head already exists. Files: `loop_gh.py`. Check: new cases in `test_ci_wait.py` (labels after the call, one comment only, repeat is a no-op, refusal with a verdict present).
4. Code adds triage cases to `.claude/skills/github-loop/evals/test_ci_wait.py` (or `test_triage_ci.py` if clearer): an issue with `to-review`, a Code result for head H, a `ci-pending` note for H and no `code-working` yields one `work` entry `review` for head H via `triage.py --role lead`; the same issue with `code-working` yields "claimed ... still running"; after a verdict on H it yields nothing. Files: the eval file(s). Check: all pass on unchanged `triage.py`.
5. Code updates `.claude/skills/github-loop/references/lead.md` Review step 1 and a new step before the verdict: after the diff read, run `ci-wait` on the exact head; wait while pending (about 15 minutes total, reading the diff meanwhile); post the verdict only for `ready`, `failed` or `none`; on exit 4 run `release-ci` and stop without a verdict. State that D083 is unchanged (no APPROVED while a check is pending or failing). Update `references/events.md` or `runbook.md` where the stall is described. Files: `references/lead.md`, `references/events.md` (and `references/runbook.md` only if it describes the stall). Check: the text names `ci-wait`, `release-ci` and exit 4 exactly as the scripts do.
6. Code wires the new test file into the existing `npm run test:loop` (it already discovers `test_*.py`, so no `package.json` change is expected) and records the slice in `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` (one entry each; check the last entry number first). Files: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: `npm test` exits 0 and runs the new tests.

Model plan: build opus (loop control logic); review opus (hard stop, risk: loop scripts and CLAUDE.md-level rules, `Risk: high`); fix opus (one attempt, then Leo).

## Tests

- New: `.claude/skills/github-loop/evals/test_ci_wait.py` (stdlib `unittest`, fixtures, no network, no real sleeping: the interval is injected). "Tests pass" means exit 0 with every case in tasks 1, 3 and 4 green.
- From the repository root: `npm ci`, `npm test` (includes `test:loop`), lint and `npm run check:deps` exit 0. No file mode `100755` added (`git diff --summary`). `git diff --stat origin/main...HEAD` lists only the files in scope.
- Cannot run in a cloud session: a real pending CI run. First live proof is the next PR where Code posts READY while checks are `in_progress`: the Lead run must either wait and verdict, or post the `ci-pending` note and release the claim.

## Merge plan

- Branch: `claude/loop-ci-wait`. Merge method: merge commit (D073/D084), never squash; delete the branch after the merge.
- Commits: `LOOP-CI-WAIT: <what changed>`, one per task; the plan commit cites it too.
- Merge conditions: an approved Opus verdict on the exact head with `Request check: 5 of 5 items done`, green checks on that head, then Leo's proxy audit (PASS or FIX). This is Risk: high (loop control logic), so Leo taps Merge himself and replies `CONTINUE: merged`; the Code task does not merge it.
- Commits: LOOP-CI-WAIT: <what changed>
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: .claude/skills/github-loop/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-loop-ci-wait.md

## Status

Plan written 2026-12-10 by the Lead. Assumptions: CI wait bound 15 minutes; `ci-pending` is a new comment type, ignored as a reply by `loop_guard.py`; status document is `docs/PROJECT-STATE.md`.

Build 2026-12-10 by Code on `claude/loop-ci-wait`, one commit per task (tasks 1 to 6). Results:

- `loop_gh.py ci-wait` and `loop_gh.py release-ci` added; `ci-pending` added to `TYPES` (`check_reply.py`, Lead only, names pr and head) and to `NOT_REPLIES` (`loop_guard.py`). `triage.py` not changed: the new triage cases pass on it as it is.
- `cmd_merge`, `merge-check`, the D083 text, workflows, `apps/`, `packages/` and dependencies are unchanged.
- `npm run test:loop`: 41 tests OK (21 new in `evals/test_ci_wait.py` plus 20 existing in `evals/test_route_event.py`). `npm test`, `npm run lint` and `npm run check:deps` exit 0. No file mode 100755 added.
- Not run here: a real pending CI run; the first live proof is the next PR whose result is posted while checks are in progress.

APPROVED by lheiiyy on 2026-12-10
