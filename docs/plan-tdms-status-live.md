# Plan: TDMS-STATUS-LIVE

Issue #148. Task ID for commits: `TDMS-STATUS-LIVE` (every commit, the plan commit included, starts with it). Tooling follow-up of TDMS-STATUS-DASH; not an FS slice and not a ROADMAP row, so it is its own slice. Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Request items, N = 6 for the D083 `Plan check`: (1) plan progress from the Slice status table; (2) Note column, milestone line and current loop work; (3) tests with a real fixture; (4) Render static-site hosting steps that serve only three files; (5) token steps and CSP unchanged, read-only; (6) docs. Code starts from updated `main`; if FS-04-BOOT (#146) is not merged, it rebases on it before the PR (both touch `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`).

## Goal

Make the live status dashboard count slices from the `## Slice status` table in `docs/PROJECT-STATE.md` (16 Done, FS-17 Blocked today) instead of merged PR titles, show each slice's Note, the milestone line and the current loop work, and describe in the README how Leo hosts it by hand on a free Render static site that serves only `index.html`, `app.js` and `core.js`. Out of scope: `render.yaml`, any live Render, Neon or Cloudflare setting, `apps/`, `packages/`, `.github/`, any write from the page, new dependencies, FS-17, FS-18.

## Tasks

Model plan: build sonnet; review sonnet (Risk: normal, small tooling diff); fix sonnet, opus on a second attempt

1. Parser tests first (Code). In `tools/status-dashboard/core.test.mjs` plus a new fixture `fixtures/project-state-excerpt.md` (a verbatim copy of today's `## Slice status` table, FS-01 to FS-17, with a few lines of text around it) and the existing `fixtures/plan-excerpt.md` (extended only if it lacks FS-16, FS-17 or the §12 milestone table): tests for `parseStatusTable` (16 Done, FS-17 Blocked, the rest Not started; Note kept), the error cases (unknown status word, unknown FS id, duplicate row, missing table), `parseMilestones` (M1 to M3 and REL-1), and a parity test that the new parser returns the same result as `tools/roadmap-page/core.mjs` on the same text (imported read only, so the two copies cannot drift). Check: the new tests fail before task 2.
2. Pure core (Code). In `core.js` add `parseStatusTable(markdown, knownIds)` and `parseMilestones(planMarkdown)`, ported from `tools/roadmap-page/core.mjs` with the same rules (status exactly `Done`, `In progress`, `Next` or `Blocked`; a slice not listed is `Not started`; a clear error is thrown on an unknown word, an unknown FS id or a duplicate row). `planProgress` takes the table as the only source of Done and Blocked; an open issue or PR title that names an FS id marks a slice that is Not started or Next as in progress, and never changes a Done or Blocked slice. Add `milestoneState` (a milestone is reached when its "After" FS id is Done; REL-1 names a phase, not an FS id, so it shows as not tracked) and `loopWork` (open Autopilot issues, including small slices with no FS row, such as FS-04-BOOT). Remove `fsDone()`, its export and its tests, so the two sources cannot disagree. `core.js` stays pure and loadable in the browser and in node:test. `tools/roadmap-page/` is not changed. Check: task 1 tests pass; no `fsDone` is left in the folder.
3. Page (Code). `app.js` reads `docs/PROJECT-STATE.md` through the contents API next to `docs/PLAN.md`, parses it, and on a parse error shows a clear error banner with the parser's message instead of numbers. The closed-PR request used only by `fsDone` is dropped if nothing else needs it. The page shows each slice's Note, the milestone line (M1 reached) and the loop-work list. The Content-Security-Policy keeps `connect-src https://api.github.com` only; the page never writes to GitHub; token handling is untouched. Check: Playwright at 1280, 768 and 375 px with mocked GitHub responses; screenshots in `tools/status-dashboard/screenshots/` (the Lead opens one per size); no horizontal scroll at 375.
4. Hosting steps (Code). `tools/status-dashboard/README.md` gets numbered Render steps for Leo's tablet: type Static Site; repository `lheiiyy/tdms`; branch `main`; root directory empty; build command `mkdir -p dist/status && cp tools/status-dashboard/index.html tools/status-dashboard/app.js tools/status-dashboard/core.js dist/status/`; publish directory `dist/status`; Auto-Deploy on; no environment variable. Only those three files are published: fixtures (real issue and PR text from this private repository), tests, screenshots and the README never are. Every Render value that cannot be confirmed from the cloud session (render.com is blocked) is marked UNVERIFIED in the README, with one line telling Leo to say so if the Render form differs. A test in `core.test.mjs` reads the build command from the README, runs it in a temporary folder and asserts that exactly `index.html`, `app.js` and `core.js` are published. The token steps (fine-grained, this repository only, read-only, 90 days, kept only in the browser) stay as they are. Check: that test passes.
5. Docs (Code). `docs/design-status-dashboard.md` (only the lines this changes: plan source, the title-based count removed, hosting), `docs/PROJECT-STATE.md` (a short TDMS-STATUS-LIVE line; everything else kept), `docs/CHANGELOG.md` (one entry) and this plan's Status section. Check: each names TDMS-STATUS-LIVE; none claims a Render, Neon or Cloudflare setting changed.
6. Verify (Code). Run the acceptance list in Tests; the phase 2 result carries `Plan check: 6 of 6 request items covered`.

Commits (all start with `TDMS-STATUS-LIVE`): the plan, then tasks 1 and 2 (tests red, then core green), task 3, task 4, task 5.

Open points Code must not guess (stop rule): any Render form value it cannot confirm stays UNVERIFIED in the README. If reading `docs/PROJECT-STATE.md` through the contents API fails (the endpoint returns the body only up to 1 MB), Code reports `BLOCKED — REASON — DECISION REQUIRED` with the response instead of switching to another endpoint. No `package.json` change is planned; if one becomes needed Code stops and asks.

## Tests

- Tooling: `node:test` through `npm run test:status`; Playwright (the preinstalled Chromium) against the static files with mocked `api.github.com` responses at 1280, 768 and 375 px. No new dependency, database or deploy.
- "Tests pass": `npm ci`, `npm test`, `npm run test:status`, `npm run lint` and `npm run check:deps` exit 0; CI green on the exact head; no file mode 100755; `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: the real Render form and a real deploy (Leo's step), a live GitHub call with Leo's token, and a real tablet (WebKit UNVERIFIED).

## Merge plan

- Branch: `claude/tdms-status-live`. Merge method: merge commit. One PR (title starts `TDMS-STATUS-LIVE`, body `Refs #148`).
- Conditions: the owner's `APPROVED`; a Lead verdict on the exact head with `Request check: 6 of 6 items done`; green checks on that head.
- Release policy: no deploy
- Risk: normal
- CI required: yes
- Files in scope: tools/status-dashboard/, docs/design-status-dashboard.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-tdms-status-live.md

Readiness: repository, labels, CI and merge commits READY; rulesets UNVERIFIED (private repository on a free plan; `loop_gh.py merge` is the gate); Render hosting NEEDS SETUP (Leo, by hand after the merge; values UNVERIFIED until he sees the form); database, secrets and connectors NOT REQUIRED.

Checklist for Leo by hand: (1) reply `APPROVED`; (2) after the merge, follow the Render steps in `tools/status-dashboard/README.md` on the tablet; (3) create the fine-grained read-only token for this repository.

APPROVED by Leo (owner action on his delegation) on 2026-12-11

## Status

Built on `claude/tdms-status-live`, tasks 1 to 5 done. Decisions: the README names the repository as `<owner>/tdms` because the existing guard test forbids the owner name in dashboard files; `pulls-closed.json` and the closed-PR request were removed with `fsDone`. Tests: `npm run test:status` 26 pass (parity with `tools/roadmap-page`, build-command test); `npm run test:roadmap` 22 pass. Playwright (Chromium, mocked GitHub) at 1280, 768 and 375 px: no horizontal scroll; a bad table shows the parser error. Screenshots: `tools/status-dashboard/screenshots/live-1280.png`, `live-768.png`, `live-375.png`. WebKit and a real Render deploy UNVERIFIED.
