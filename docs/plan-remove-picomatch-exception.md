# Plan: remove-picomatch-exception

Issue #99. Task ID for commits: `FS-04` with advisory `GHSA-fc5q-39xc-vjpf`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

End the red CI step "Audit all dependencies" on `main` and on the open PRs. The advisory GHSA-fc5q-39xc-vjpf (picomatch) is no longer reported, so the fail-closed script `tools/audit-exceptions.mjs` reports a stale allowlist entry and exits 1, as D086 designed. Lead check on 2026-11-18 (`npm audit --package-lock-only --json` on `main` 3330e63): 0 high, 0 critical, 27 moderate; no picomatch row. The lockfile is unchanged (picomatch 4.0.7).

- Users: Leo (owner); Lead and Code tasks reading CI.
- Scope: delete the one entry in `tools/audit-exceptions.json` (the file stays as an empty array `[]`); update the one test that reads the real file; record the closure of D086 as a new decision; PROJECT-STATE and CHANGELOG.
- Out of scope: any dependency or lockfile change, any other advisory, any other CI step, application code, the script logic (`tools/audit-exceptions.mjs`), `.github/workflows/ci.yml`, D086's own text, the open PRs #92, #94 and #98.
- Success: `node tools/audit-exceptions.mjs` exits 0 with the empty allowlist; CI green on this PR's exact head.
- Risks: a later high advisory now fails CI at once (intended: that is the rule); the decision number collides with PR #98 (handled in Task 3).

## Tasks

1. **Allowlist** `tools/audit-exceptions.json`: delete the one GHSA-fc5q-39xc-vjpf entry so the file is exactly `[]` plus a newline (Prettier format). The file and its schema stay, so a future exception needs only a new entry with Leo's OK. Check: the file parses to an empty array; `node tools/audit-exceptions.mjs` exits 0 after `npm ci`.
2. **Tests** `tools/audit-exceptions.test.mjs`: the test "the real tools/audit-exceptions.json is well formed and has the one D086 entry" becomes "... is well formed and empty": `validateAllowlist(raw)` gives no errors, the parsed list has length 0, and `evaluate` with that allowlist on an existing fixture report with no high advisory passes (add no new fixture unless none fits, and then only under `tools/fixtures/audit/`). Every other test and fixture stays unchanged. Check: `npm run test:tools` passes; `git diff` on the test file touches only that one test.
3. **Docs**:
   - `docs/DECISIONS.md`: a new decision closing D086 (index row and section): ended 2026-11-19; the advisory is no longer reported (npm audit 0 high, 0 critical; picomatch 4.0.7 unchanged in the lockfile); the entry was removed before the 2026-12-18 expiry; the script, the CI step and the fail-closed checks stay; D086's rule for future exceptions is unchanged. D086's text is not rewritten. **Number:** open PR #98 already uses D087, so this decision takes **D088** and the "continue from" line moves to D089; whichever of the two PRs merges second resolves only that line.
   - `docs/PROJECT-STATE.md`: in the "Audit exception" paragraph, remove the open item "remove the picomatch exception when a fix ships ... expiry 2026-12-18" and the merge-order wording that depends on it; state that D088 closed D086 and the allowlist is empty. Keep the two follow-ups from the review of PR #97 (they are not yet written on `main`, so add them as open items): Lead MINOR, a high package row with no object `via` is not judged; NIT, the expiry is checked only while the advisory is high. New merge order: this PR first, then #92, #94 and #98 one at a time.
   - `docs/CHANGELOG.md`: one line.
   - This plan's Status section.
   Check: `git diff` shows changes only in these files; D086's section text is byte-identical.

Commits: one per task, for example `FS-04: remove picomatch allowlist entry (GHSA-fc5q-39xc-vjpf)`; every commit message cites FS-04 and GHSA-fc5q-39xc-vjpf.

Model plan: build sonnet; review opus (hard stop: Risk: high, CI security gate and authority document DECISIONS); fix opus, opus on a second attempt.

## Tests

- `npm test` (includes `tools/audit-exceptions.test.mjs` through `test:tools`), `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps` exit 0.
- `node tools/audit-exceptions.mjs` exits 0 locally after `npm ci`; the output is shown in the PR.
- CI on the exact head fully green, including "Audit all dependencies" and the unchanged production audit step.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Cloud limit: `npm audit` needs registry access (it worked in the Lead's session); if blocked, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/remove-picomatch-exception`, from `main`. Code builds on this branch, after the plan commit.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Commits: `FS-04: <what> (GHSA-fc5q-39xc-vjpf)`.
- Merge conditions: the Lead's APPROVED verdict on the exact head (Opus) with `Request check: N of N`; Code's phase 2 result with `Plan check: N of N`; CI green on that head; the proxy audit posts `PASS`; Leo taps Merge himself (Risk: high, D084).
- Order: this PR first, while `main` is red, because it is the fix. Then #92, #94 and #98 one at a time: each merges updated `main` into its branch (merge commit, no rebase) and is re-reviewed on its new head. #98 also edits DECISIONS, PROJECT-STATE and CHANGELOG: resolve only the "continue from" line and the status lines, keeping both changes.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: tools/audit-exceptions.json, tools/audit-exceptions.test.mjs, tools/fixtures/audit/, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-remove-picomatch-exception.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | readiness.py |
| Loop labels, skill, Autopilot form | READY | readiness.py |
| CI workflows | READY | 2 workflows; `ci.yml` is not changed |
| Advisory no longer reported | READY | Lead ran `npm audit --package-lock-only` on 3330e63: 0 high, 0 critical, no picomatch |
| `npm audit` registry access in Code's session | UNVERIFIED | CI is the evidence if blocked |
| Rulesets / branch protection | UNVERIFIED | private free plan; `loop_gh.py merge` is the gate |
| New dependency, secrets, hosting, database, migrations, browser tests | NOT REQUIRED | none used |

Owner checklist: reply `APPROVED` (or `REVISE:` if you want D087 instead of D088); after the Lead's APPROVED verdict and the proxy `PASS`, tap Merge yourself.

## Status

- Built 2026-11-19 on `claude/remove-picomatch-exception` (Code, sonnet). T1 allowlist emptied; T2 the real-file test expects a well-formed empty list (other 29 tests and every fixture unchanged); T3 D088 closes D086 (D086 text unchanged, "continue from" now D089), PROJECT-STATE and CHANGELOG updated.
- Tests: `npm test` exit 0; `node --test tools/audit-exceptions.test.mjs` 30 pass, 0 fail; `npm run lint`, `typecheck`, `lint:layers`, `check:deps` exit 0; `node tools/audit-exceptions.mjs` exit 0 ("Audit check passed: no high or critical advisory outside the allowlist (0 ignored).").
- Waiting for: the Lead's Opus review, CI on the exact head, the proxy PASS, then Leo's Merge tap (Risk: high).

APPROVED by lheiiyy on 2026-11-18
