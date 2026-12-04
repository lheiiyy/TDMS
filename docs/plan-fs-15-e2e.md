# Plan: fs-15-e2e

Issue #123. Task ID for commits: `FS-15-E2E` (every commit, including this plan commit, starts with it). Follow-up of FS-15 items 1 and 2; its own slice, not a ROADMAP row. Repo identity checked: lheiiyy/tdms. Leo's `APPROVED` on this plan is the slice approval.

## Goal

Run the Playwright checks (Chromium and WebKit) in CI so WebKit, the engine of iOS Safari, is proven on every relevant PR before FS-15-FIX (theme) changes the sign-in and shell screens. Out of scope: `apps/api`, `db/`, hosting, the theme, new tests, repository settings, new dependencies (Playwright 1.63.0 is already approved).

Request items (N = 7, for the D083 `Plan check`):

1. CI installs the Playwright browsers (Chromium and WebKit, with system dependencies) and runs `npm run e2e -w apps/web`.
2. Extra minutes per run stated honestly; kept low by a browser cache and a path filter; D091 cancellation stays.
3. Name of the check Leo adds to branch protection, if any; no repository setting changed.
4. `.prettierignore` ignores `test-results/` and `playwright-report/`.
5. Failure artifacts: report and traces uploaded on failure, 7 days, nothing sensitive in the output.
6. A real WebKit difference is reported and fixed only inside `apps/web`; an unclear cause is BLOCKED; no check skipped or weakened.
7. Docs: PROJECT-STATE (FS-15 follow-ups 1 and 2 done), CHANGELOG, one line in STAGING saying where the report is found.

Decisions (with reasons):

- **Own job `e2e`, parallel to `test`** (item 1). Reason: `test` needs a Postgres service and the API image build, `e2e` needs neither; a separate job does not lengthen the wall time of `test`, and a failure names the browser job. The job `test` and its steps stay unchanged (D091).
- **Path filter inside the job, not on the workflow** (item 2). A workflow-level `paths:` would skip the whole `ci.yml` (lint, tests, audit) and leave a PR unchecked. The `e2e` job always starts and always reports a result, and its first step compares the changed files with `apps/web/`, `packages/shared/`, `.github/workflows/ci.yml`, `package.json` and `package-lock.json` (the last two are added to Leo's list because a Playwright or Vite bump arrives only through them). If none changed, every later step is skipped and the job passes in seconds. On a `push` to `main` it always runs. No third-party action is used: a plain `git diff --name-only` against `github.event.pull_request.base.sha` (checkout with `fetch-depth: 0`).
- **Browser cache** keyed by the Playwright version and the runner OS (`~/.cache/ms-playwright`, `actions/cache@v4`). On a hit only `npx playwright install-deps chromium webkit` runs (system packages are not cached); on a miss `npx playwright install --with-deps chromium webkit`.
- **Check name for Leo: `e2e`.** The repository is private on a free plan: the readiness scan found no branch protection or rulesets, and `loop_gh.py merge` is the only gate (it reads every check run of the head, so `e2e` is part of the gate once it exists). Leo adds `e2e` (and `test`) to branch protection only if he enables it; this slice changes no setting.

Extra CI minutes per run (an estimate, replaced by the measured figure in Code's result): the `e2e` job runs in parallel and is billed separately. Cold cache about 5 to 6 minutes (checkout and `npm ci` about 1; browser download and system packages about 2; `vite build`, two servers and the checks in two browsers about 2). Warm cache about 3 to 4 minutes. A PR with no relevant change: 1 billed minute. A PR that touches the web app goes from about 4 to about 8 minutes per run; the month's 2,000 free minutes (D091) allow about 250 such runs, so the filter matters. If the first measured warm run is over 6 minutes, Code stops and asks Leo before adding more.

## Tasks

1. **Workflow job** (items 1, 2, 3, 5), `.github/workflows/ci.yml`: add job `e2e` (`runs-on: ubuntu-latest`, `timeout-minutes: 15`, the existing `permissions: contents: read`): checkout (`fetch-depth: 0`), setup-node 22, a `changes` step writing `run=true|false` to `$GITHUB_OUTPUT`, then (all `if: steps.changes.outputs.run == 'true'`) `npm ci`, `npm run build -w packages/shared`, browser cache, browser install, `npm run e2e -w apps/web`, and an upload step `if: failure()` for `apps/web/playwright-report/` and `apps/web/test-results/` with `actions/upload-artifact@v4`, `retention-days: 7`, `if-no-files-found: ignore`. No secrets and no new `env`. Check: actions pinned to major tags as the file already does; YAML parses; the `test` job is byte-for-byte unchanged; `e2e` passes on the exact head with Chromium and WebKit.
2. **Playwright output** (items 4, 5), `.prettierignore` and `apps/web/playwright.config.ts`: add `test-results/` and `playwright-report/` to `.prettierignore`; in the config only, the reporter becomes `process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list'` and `use` gets `trace: 'retain-on-failure'`, so the artifact holds a report and traces and local runs are unchanged. Check: after a local e2e run, `npm run lint` reports nothing from those folders; if the folders are not already ignored by git, add them to `.gitignore` (in scope).
3. **WebKit result** (item 6), only if needed: read the first CI run. A failure from a real WebKit difference is fixed in `apps/web` (test or code) and described in the result; an unclear cause is `BLOCKED — REASON — DECISION REQUIRED`. Never `test.skip`, a looser tolerance or a deleted assertion. Check: the CI log shows both projects, `chromium` and `webkit`, with 0 failed.
4. **Docs** (item 7), `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/STAGING.md`: PROJECT-STATE marks FS-15 follow-ups 1 and 2 done (the FS-15 row, the open-items lines and the "Next slices" line) and records the measured minutes; CHANGELOG one entry dated on the build day; STAGING one line: "The e2e report: on a failed run, open the run's Summary page, Artifacts, `playwright-report` (kept 7 days)." Check: `grep` finds `playwright-report` in STAGING and `FS-15-E2E` in CHANGELOG and PROJECT-STATE.

Model plan: build sonnet (one workflow job, config and docs); review opus (risk path `.github/**`); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build` and `npm test` exit 0, run fresh (`npm test` does not include e2e).
- `npm run e2e -w apps/web` in CI: Chromium and WebKit, every check passes. A cloud session may not run WebKit, so CI on the exact head is the proof; Code does not claim WebKit passed from a local run.
- Path filter: a docs-only commit on the branch shows `e2e` ending in seconds with its steps skipped. Cache: the first run is a miss, the next push a hit.
- Honest gap: the failure-artifact upload is judged by its YAML unless a real failure happens; no check is broken on purpose.
- `git diff --name-only origin/main...HEAD` lists only the files under Files in scope.

## Merge plan

- Branch: `claude/fs-15-e2e`. One PR. Merge method: merge commit (D073, D084), never squash; delete the branch after.
- Conditions: Lead verdict APPROVED on the exact head with `Request check: 7 of 7` (Opus review), CI green on that head including `e2e`, the owner proxy audit posts `PASS`, then Leo taps Merge himself. Code's result carries `Plan check: 7 of 7`.
- Commit format: `FS-15-E2E T<n>: <what changed>`, one commit per task 1, 2 and 4 (task 3 only if a fix is needed).
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: .github/workflows/ci.yml, .prettierignore, .gitignore, apps/web/playwright.config.ts, apps/web/e2e/, apps/web/src/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/STAGING.md, docs/plan-fs-15-e2e.md

Readiness (scan on 2026-12-03):

| Item                                            | Status       | Note                                                            |
| ----------------------------------------------- | ------------ | --------------------------------------------------------------- |
| Repository, labels, skill, issue form           | READY        | found                                                           |
| CI workflows                                    | READY        | `ci.yml` exists; a job is added                                 |
| Playwright 1.63.0                               | READY        | already approved; no new dependency                             |
| Browsers and system packages on `ubuntu-latest` | UNVERIFIED   | installed in the job; WebKit never run in a cloud session       |
| CI minutes                                      | NEEDS SETUP  | Free plan, D091; Leo may set a $0 Actions budget as a hard stop |
| Branch protection and rulesets                  | NOT REQUIRED | private free plan; no setting changed here                      |
| Secrets, database, hosting, external APIs       | NOT REQUIRED | e2e uses mocked `/api/v1` calls and local servers               |

Owner checklist: (1) reply `APPROVED`; (2) after the build, read the measured minutes in the result; (3) wait for the owner audit `PASS`, then tap Merge; (4) add the check `e2e` to branch protection only if you ever enable it.

APPROVED by Leo (owner approval on Leo's delegation) on 2026-12-03

## Status

Built; e2e job passes in Chromium and WebKit (104 checks, about 3 min 50 s on the first run of the head). Decision (owner CONTINUE, 2026-12-04): echo server proves WebKit sends the cookie and CSRF header; the Cookie assertion on a `page.route`-fulfilled request runs in Chromium only; no skip, no retry. Scope addition approved: `apps/web/e2e/echo-server.mjs`, `apps/web/vite.config.ts`.
