# Plan: status-dash

Issue #47. Task ID for commits: `TDMS-STATUS-DASH`. Not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity checked: lheiiyy/tdms.

## Goal

Build the read-only live status dashboard exactly as `docs/design-status-dashboard.md` says (approved by Leo on 2026-11-11, recorded in `docs/PROJECT-STATE.md`): static files, no backend, no build step, no new dependency, no token or repository name in code. Out of scope: hosting or publishing the page (a separate step after merge, with Leo), any write call to GitHub, `apps/`, `packages/`, `db/`, `.github/`, config.

The spec lives only on branch `claude/status-dashboard-spec`. Code branches from `main` and copies that one file in with `git checkout origin/claude/status-dashboard-spec -- docs/design-status-dashboard.md`; no merge or rebase of the old branch.

## Tasks

1. Bring in the spec file, then write tests first: `tools/status-dashboard/core.test.mjs` and `fixtures/` (real excerpts of `docs/PLAN.md`, issue and PR JSON, loop comment headers). Check: the tests exist and fail only because `core.js` is missing.
2. `tools/status-dashboard/core.js` (pure, no `fetch`, `Date`, `localStorage` or `document`): `parsePlan`, `fsDone`, `turnOf`, `needsYou`, `parseLoopHeader`, `riskOf`, `stale`. Check: `node --test tools/status-dashboard/core.test.mjs` passes.
3. `tools/status-dashboard/app.js` (the only file with `fetch`, clock and `localStorage`; ETag; refresh pauses when the tab is hidden; `textContent` only for data) and `index.html` (design tokens, light and dark, CSP meta with `connect-src https://api.github.com` only), plus a short `README.md` for the token steps. Check: the guard tests pass; manual check with mocked responses at 390 and 768 px, both colour schemes, and a missing, wrong and rate-limited token.
4. Root `package.json`: add `test:status` (`node --test tools/status-dashboard/core.test.mjs`) and append it to the `test` chain; no dependency. Check: `npm test` exits 0.
5. Docs: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` (next free entry; Code reads the last line first) and this plan's Status section. Check: the lines exist and only those facts changed.

Model plan: build sonnet; review sonnet (normal risk, no risk path touched); fix sonnet, opus on a second attempt.

## Tests

- node:test in `core.test.mjs` proves at least: `parsePlan` returns all 41 FS rows from the current `docs/PLAN.md` (FS-08, whose size is not S, M or L, is kept; `FS-00` and `FS-00b` ignored); `fsDone` ignores ranges such as `FS-01..FS-41` and ids outside the title prefix; `needsYou` ordering matches spec §6; `stale` flags `code-working` older than 90 minutes (89 no, 91 yes); `turnOf` for every label; `riskOf`; `parseLoopHeader` on a plan, result and verdict header.
- Guard tests: `core.js` has no `fetch`, `Date`, `localStorage` or `document`; `app.js` has no `innerHTML` with data, and no token, repository name or ID appears in the folder.
- "Tests pass" means `npm test` exits 0 and `node --test tools/status-dashboard/core.test.mjs` passes. Rendering in a real browser against live GitHub cannot run in a cloud session; it is checked with mocked responses only, and the live check is Leo's after hosting.

## Merge plan

- Branch: `claude/status-dash`. Merge method: merge commit (D073), never squash; delete the branch after.
- Commit format: `TDMS-STATUS-DASH: <what changed>`, one commit per task 1 to 5, the plan commit included.
- Merge conditions: an approved Lead verdict on the exact head, green checks, and Leo's `OK i-merge #<PR>` (the repository's merge phrase).
- Release policy: no deploy. Hosting is a separate OK from Leo after merge.
- Risk: normal
- CI required: yes
- Files in scope: tools/status-dashboard/, docs/design-status-dashboard.md, docs/plan-status-dash.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, package.json

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repository, loop labels, skill, issue form, merge method | READY | checked by `readiness.py` |
| CI workflows | READY | 2 workflows; `npm test` runs in CI |
| New dependency | NOT REQUIRED | node:test and plain JS only |
| Secrets, database, hosting | NOT REQUIRED | no deploy; the token is entered by Leo later |
| Fine-grained read-only token (spec §8) | NEEDS SETUP | Leo creates it after hosting; not needed to build |
| Hosting check (spec §10) | UNVERIFIED | Artifact vs GitHub Pages decided after merge, with Leo |

Owner checklist: reply `APPROVED`; later, after merge, decide hosting and create the read-only token by hand.

## Status

Plan written 2026-11-12 by the Lead.

APPROVED by lheiiyy on 2026-11-12.

Built 2026-11-12 (Code), tasks 1 to 5 done, one commit each. Tests: `node --test tools/status-dashboard/core.test.mjs` 16 pass, 0 fail; `npm test` exit 0 (legacy, deps check, tools, loop, status, workspaces). Mocked-response check (390, 768, 1024 px, light and dark, token missing, wrong, rate-limited): no horizontal scroll, no console errors except the mocked 401 and 403; screenshots in `tools/status-dashboard/screenshots/`. Decision: `riskOf` returns `high` when no Lead plan or Risk line is found, so the owner is told to tap Merge. Open: hosting and the token (Leo, after merge); live check against GitHub is Leo's.
