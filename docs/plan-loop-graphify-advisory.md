# Plan: LOOP-GRAPHIFY-ADVISORY

Issue #173. Task ID for commits: `LOOP-GRAPHIFY-ADVISORY`. A fix of the github-loop itself, its own slice (not a ROADMAP row). Leo's `APPROVED` on this plan is the slice approval.

## Goal

The Graphify check run can stay `queued` for hours (seen on #168, #169 and #171). The Lead waits for every check on the exact head, so it released the claim with `ci-pending` and no later run reviewed. Make Graphify advisory: the Lead waits only for the required checks `test` and `e2e` on the exact head, and never waits for, fails on or releases for Graphify. If Graphify reports a result, it is shown as advice only.

- Request items: (1) Lead review waits only for `test` and `e2e`; Graphify is never waited for, never a failure, never a reason for `ci-pending`, and its findings may be included as advice. (2) The D083 rule for the required checks is unchanged: no APPROVED while `test` or `e2e` is pending or failing. (3) The merge gate keeps its behaviour; the only change is the same Graphify exclusion, shown in Task 2. (4) Tests for the check-selection rule. (5) Docs: PROJECT-STATE, CHANGELOG, this plan file.
- Out of scope: `.github/workflows`, the Code routine rules, `apps/`, `packages/`, dependencies, schema, and any change to the required `test` and `e2e` checks.

## Tasks

1. **Check selection.** In `.claude/skills/github-loop/scripts/loop_gh.py` add one pure helper that splits the check runs of a head into required and advisory (a run whose name equals `Graphify`, compared case-insensitively, is advisory; every other check, including `test` and `e2e`, stays required). `ci_state` and `ci-wait` judge only the required runs and the commit status as today; the `ci-wait` output gains an `advisory` list (name and state) that the Lead may quote as advice. `release-ci` behaves as before for the required checks. Check: the new tests in Task 3 pass.
2. **Merge gate.** In `cmd_merge` the same helper removes advisory runs from the `bad` list only; every other check, the commit status and the "plan requires CI and none reported" rule are unchanged, and a Graphify run is printed as advice. Check: tests show a queued or failed Graphify run no longer blocks the merge while a pending `test` still does (exit 6).
3. **Tests** in `.claude/skills/github-loop/evals/test_ci_wait.py` (existing file, same style): Graphify queued does not block a verdict; Graphify failed does not make `failed`; `test` pending is `pending` even when Graphify is green; `e2e` failed is `failed`; only Graphify reported and `CI required: yes` is `pending` (no required check has reported); the merge gate cases of Task 2. Check: `npm run test:loop` exits 0.
4. **Skill text.** `.claude/skills/github-loop/references/lead.md` (Review step 4 and the Review checklist line "CI state") and the `loop_gh.py` module docstring say: required checks are `test` and `e2e`; Graphify is advisory advice only; D083 is unchanged for the required checks. Check: the text matches the code; `git diff` touches only `.claude/skills/github-loop/`.
5. **Docs.** `docs/PROJECT-STATE.md` (one slice entry, with the open item that an advisory name list is code, not a setting), `docs/CHANGELOG.md` (one line). Check: additions only in these two files and this plan.

Commits: one per task, each starting with `LOOP-GRAPHIFY-ADVISORY`.

Model plan: build opus; review opus (hard stop: risk path under `.claude/skills/github-loop/`, Risk: high); fix opus, opus on a second attempt.

## Tests

- `npm run test:loop`, `npm test`, `npm run lint` and `npm run check:deps` exit 0.
- No file mode 100755 added (`git diff --summary origin/main...HEAD`).
- CI on the exact head is green for `test` and `e2e`; Graphify is not waited for.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.

## Merge plan

Branch `claude/loop-graphify-advisory`, one PR. Merge method: merge commit. The owner merges: the Lead's verdict on the exact head, the Opus proxy audit (`PASS`) and green required checks come first, then Leo taps Merge himself (D084).

Risk: high
CI required: yes
Files in scope: .claude/skills/github-loop/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-loop-graphify-advisory.md
Release policy: no deploy

Commits: `LOOP-GRAPHIFY-ADVISORY: <what>`

## Readiness

Repository access, loop labels, the skill on `main`, CI workflows and merge commits are READY (readiness.py). Rulesets are UNVERIFIED (free plan, 403); branch protection is NOT REQUIRED. Owner checklist: reply `APPROVED`; tap Merge yourself after the proxy audit.

APPROVED by Leo's delegate on 2026-12-16

## Status

Built. Tasks 1 and 2 are one commit (same file). `npm run test:loop`: 50 tests OK. Decision: advisory names live in code (`ADVISORY_CHECKS`).
