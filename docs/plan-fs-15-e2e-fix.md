# Plan: fs-15-e2e-fix

Issue #126. Task ID for commits: `FS-15-E2E-FIX` (every commit, including this plan commit, starts with it). A fix after FS-15-E2E; its own slice, not a ROADMAP row. Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md`.

## Goal

Stop the `e2e` job from hanging in `npx playwright install --with-deps chromium webkit` (apt stalls at "Need to get 152 MB of archives"; seen on PR #124 and on `main` at 4749f91, run 47240633627). A hang costs 15 billed minutes, turns `main` red and blocks the Render staging deploy (`autoDeployTrigger: checksPass`). Out of scope: any image or new action (if only an image fixes it, Code stops and asks Leo), the `test` job, `apps/`, `db/`, repository settings, new dependencies, the Node 20 action warning.

Request items (N = 5, for the D083 `Plan check`): (1) a step limit on both install steps; (2) one automatic retry of the install inside the step, never of the e2e checks; (3) apt fails fast if Playwright passes it through; (4) job limit 15 min, path filter, fail-safe, cache key, D091 cancellation and failure artifact unchanged; (5) docs: one PROJECT-STATE line and one CHANGELOG entry.

Decisions (with reasons):

- **Step limit** (item 1). `timeout-minutes: 6` on both install steps. Normal time is about 1 minute (the issue's figure; Code measures it from the first runs and states the real number in the result). Reason: 6 minutes is 6 times normal and fits two attempts of 150 s; a full stall now costs at most 6 minutes, not 15.
- **One retry inside the step** (item 2). A shell loop of two attempts, each `timeout -k 10 150 <command>`; on failure or timeout it logs `Install attempt N failed`, stops leftover `apt-get` and `dpkg` processes (`sudo pkill`), runs `sudo dpkg --configure -a` so the dpkg lock and state are clean, and tries once more; after the second failure the step exits 1 and the job fails. Both install commands (`install --with-deps chromium webkit` and `install-deps chromium webkit`) use the same loop. Reason: a stalled mirror usually answers on a second connection; the stalled apt must be stopped or the retry would meet its lock. The e2e step stays a single, unretried run.
- **apt fail fast** (item 3). Playwright runs `apt-get` itself, so a config file written before the install applies: `/etc/apt/apt.conf.d/99-ci-fail-fast` with `Acquire::Retries "2"; Acquire::http::Timeout "20"; Acquire::https::Timeout "20";` (written with `sudo tee`). Reason: a stalled download then errors after 20 s of silence and apt retries, instead of waiting until the job limit. Code states in the result whether it applied (the log shows the file written; the timeout cannot be forced on purpose). If it does not apply, the step limit and the retry stay and item 3 is reported as "not applicable".
- **Unchanged** (item 4): job `timeout-minutes: 15`, the `changes` step and path filter, the fail-safe, the cache key, the `if` conditions, the D091 concurrency group, the failure artifact upload and the e2e step.

## Tasks

1. **Workflow** (items 1 to 4), `.github/workflows/ci.yml`, job `e2e` only: write the apt config, add `timeout-minutes: 6` and the two-attempt loop to both install steps. Check: YAML parses; `git diff` touches no line outside the two install steps (and one shared apt-config block inside them); the `test` job is byte-for-byte unchanged; a local dry run of the loop with a fake command (`sleep 999` under `timeout 2`, then success) shows attempt 1 timing out, the log line, and attempt 2 passing; the same with two failures exits 1.
2. **Docs** (item 5), `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`, plus this plan's Status: one line in PROJECT-STATE (the hang, the fix, the measured install time), one CHANGELOG entry dated on the build day, citing FS-15-E2E-FIX. Check: `grep` finds `FS-15-E2E-FIX` in both.

Model plan: build sonnet (one workflow edit and two doc lines); review opus (risk path `.github/**`); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm run lint`, `npm run typecheck`, `npm run check:deps`, `npm test` exit 0, run fresh; YAML parses (`python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"`).
- Dry run of the retry loop as in task 1 (shown in the result), since a real apt stall cannot be forced.
- On the exact head the `e2e` job passes with Chromium and WebKit; the log shows the apt config written, the attempt line and the measured install time. This edits `ci.yml`, so the path filter runs e2e on this PR.
- Honest gap: the real stall and the real retry-after-stall cannot be reproduced; they are judged by the dry run and the YAML.
- `git diff --name-only origin/main...HEAD` lists only the files under Files in scope.

## Merge plan

- Branch: `claude/fs-15-e2e-fix`. One PR. Merge method: merge commit (D073, D084), never squash; delete the branch after.
- Conditions: Lead verdict APPROVED on the exact head with `Request check: 5 of 5` (Opus review), CI green on that head including `e2e`, the owner proxy audit posts `PASS`, then Leo taps Merge himself. Code's result carries `Plan check: 5 of 5`.
- Commit format: `FS-15-E2E-FIX T<n>: <what changed>`, one commit per task.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: .github/workflows/ci.yml, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-15-e2e-fix.md

Readiness: repository, labels, skill and CI workflow READY (found); Playwright 1.63.0 READY (no new dependency); apt behaviour on `ubuntu-latest` UNVERIFIED (the mirror stall cannot be reproduced on demand); hosting, database, external APIs and branch protection NOT REQUIRED (no setting changed). Owner checklist: (1) reply `APPROVED`; (2) read the measured install time and the apt note in the result; (3) wait for the owner audit `PASS`, then tap Merge.

APPROVED by Leo (delegate) on 2026-12-04

## Status

Built 2026-12-04 on `claude/fs-15-e2e-fix`. Approval amendments applied: each attempt `timeout -k 10 180`, step `timeout-minutes: 8`, cleanup (`pkill`, `dpkg --configure -a`) ends in `|| true` so only the second failed install exits 1. Item 3 (apt fail-fast): written by `sudo tee /etc/apt/apt.conf.d/99-ci-fail-fast` before the install; it applies to the `apt-get` that Playwright runs, but a real stall cannot be forced, so the effect is UNVERIFIED. Dry run (fake command, `timeout 2`): attempt 1 times out, cleanup runs, attempt 2 passes (exit 0); two failures exit 1. YAML parses.
