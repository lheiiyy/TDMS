# Plan: TDMS-VITE-PATCH

Task ID: TDMS-VITE-PATCH (a dependency security patch, its own slice, not a ROADMAP row). Issue #177. Status document updated by Code: `docs/PROJECT-STATE.md`.

## Goal

Patch `vite` from 8.3.5 to 8.3.7 to close the critical advisory GHSA-p4f5-76q4-ffq7 (a network-exposed dev server permits remote code execution; affects >=8.3.0 <8.3.7). The CI audit step fails on every PR until this is fixed. Leo approved the version on 2026-12-17 ("OK 8.3.7"); 8.3.7 was published 2026-11-09, older than 7 days. No user-visible change. Out of scope: any other dependency upgrade, vite 8.4.x, app code, `.github/**`, schema, permissions. The advisory is not added to `tools/audit-exceptions.json`.

## Tasks

Model plan: build sonnet; review opus (Risk: high, dependency change); fix sonnet, opus on a second attempt

Start from updated `main`. Read CLAUDE.md, docs/PROJECT-STATE.md, `tools/approved-dependencies.json`, `apps/web/package.json`, `tools/audit-exceptions.json` first. One commit per item; every commit starts with `TDMS-VITE-PATCH`.

1. Change the exact pin `vite` 8.3.5 to 8.3.7 in `apps/web/package.json` and `tools/approved-dependencies.json`. Check: `npm run check:deps` exits 0.
2. Regenerate `package-lock.json` with `npm install` so only vite and packages it pins change. Check: the lockfile diff names vite only (and its own pinned dependencies); no file mode 100755 added.
3. Confirm the audit and the gates: `node tools/audit-exceptions.mjs`, `npm run build`, `npm test`, lint and `npm run test:e2e` (CI). All exit 0; `tools/audit-exceptions.json` is unchanged.
4. Docs in the same PR: `docs/CHANGELOG.md` entry, a `docs/PROJECT-STATE.md` paragraph, and this plan file. No row is added to the Slice status table.

## Tests

`npm ci`, `npm test` (legacy suite, dependency check and every workspace test), `npm run lint`, `npm run check:deps`, `npm run build`, `node tools/audit-exceptions.mjs` and `npm audit` all pass locally. `npm run test:e2e` and `npm run test:db` run in CI with the Postgres 16 service; CI must be green on the exact head. "Tests pass" means exit 0 for each command. No new tests are needed because no code changes.

## Merge plan

Branch `claude/tdms-vite-patch`, one PR. Merge method: merge commit (not squash). Conditions: an approved Lead verdict on the exact head (Opus review), the owner proxy audit `PASS`, green CI. Risk: high, so Leo taps Merge himself (D084).

Risk: high
CI required: yes
Files in scope: apps/web/package.json, package-lock.json, tools/approved-dependencies.json, docs/CHANGELOG.md, docs/PROJECT-STATE.md, docs/plan-tdms-vite-patch.md
Release policy: no deploy (staging picks it up through the normal path after merge).
Commits: every commit starts with `TDMS-VITE-PATCH`.

## Readiness

READY: repository access, labels, skill, CI workflows (3), merge commits allowed. NOT REQUIRED: branch protection (free plan; `loop_gh.py merge` is the gate), hosting (deploy off). UNVERIFIED: rulesets (not readable on this plan). Owner checklist: tap Merge after the Opus review and the proxy audit `PASS`.

APPROVED by Leo's delegate on 2026-12-17.

## Status

Built on branch `claude/tdms-vite-patch`. Decision: the first `npm install` kept a second `vite` 8.3.5 at the root for the peers (`@tailwindcss/vite`, `@vitejs/plugin-react`, `vitest`), so the audit still failed; the root `vite`, `rolldown` and `@rolldown/*` lock entries were dropped and re-resolved, giving one vite 8.3.7. Review fix: that re-resolution also dropped the 11 nested `node_modules/vite/node_modules/lightningcss-*` platform entries (1.33.0) while keeping the nested `lightningcss` 1.33.0, so `npm ls --all` failed after `npm ci`. The lockfile was rebuilt from `main` and those 11 entries are kept exactly as on `main`. Final lockfile diff against `main`: `vite` 8.3.5 to 8.3.7; `rolldown` 1.2.16 to 1.2.19 (vite pins `~1.2.18`) with its `@rolldown/binding-*` packages; and the new optional `@rolldown/binding-wasm32-wasi` 1.2.19 with its dependencies `@emnapi/core`, `@emnapi/runtime`, `@emnapi/wasi-threads`, `@napi-rs/wasm-runtime` and `@tybys/wasm-util`. `lightningcss` and `postcss` are unchanged. Results: `npm ci`, `npm ls --all`, lint, `check:deps`, build, `npm test`, `node tools/audit-exceptions.mjs` and `npm audit --audit-level=high` exit 0; e2e and `test:db` in CI.
