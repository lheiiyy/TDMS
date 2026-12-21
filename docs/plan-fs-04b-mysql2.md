# Plan: fs-04b-mysql2

Issue #195. Task ID for commits: `FS-04b`, advisory `GHSA-f763-mv98-7rv9`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval. Repo identity: lheiiyy/tdms (matches the request).

## Goal

- **Problem.** CI step "Audit production dependencies (any advisory fails)" is red on `main` and on PR #194. Advisory GHSA-f763-mv98-7rv9 (mysql2 <= 3.24.6, high). Chain: prisma 7.10.1 pins `mysql2` 3.24.4 exactly (lockfile line 9960). The app does not use mysql2 directly (Postgres only).
- **Users:** Leo; Lead and Code reading CI. No user-facing change.
- **Value:** the production audit goes green with no exception and no prisma change; unblocks #193 / PR #194.
- **Scope:** root `package.json` `overrides` gains `"mysql2": "3.25.0"`; lockfile refresh; record the override in `tools/approved-dependencies.json` (see "Leo decides"); status documents.
- **Out of scope:** any prisma or @prisma/client bump (option (a) is not available: prisma 7.10.1 is the pinned release and there is no same-major patch known to change its mysql2 pin), any other advisory, `tools/audit-exceptions.*`, `.github/workflows/`, application code, #193 / PR #194.
- **Success:** `npm audit --omit=dev` reports 0 high or critical; `npm run check:deps` exit 0; CI `test` and `e2e` green on the exact head.
- **Risks:** (a) mysql2 3.25.0 changes its own dependencies (drops `named-placeholders`, `sql-escaper` 1.5.2 -> 1.10.3, `lru.min` ^1.1.5). Only prisma's `mysql` tooling path loads it; the pg adapter is untouched. Task 3 proves generate, build and tests. (b) The override must be removed later.
- **Effort:** small: 4 tasks, one PR.

### Pre-checks done by the Lead (2026-12-21, scratch copy, nothing committed)

| Check | Result |
| --- | --- |
| Parent | `npm ls mysql2`: `@tdms/api` -> `prisma@7.10.1` -> `mysql2@3.24.4`, devOptional, pinned exactly |
| Patched version | advisory range is <= 3.24.6. `3.24.7` exists only as canary builds. First stable above the range: `3.25.0` (published 2026-11-29, 22 days old, so the two-week age rule passes with no waiver; its transitive `sql-escaper` is locked to 1.10.3, published 2026-12-03, 18 days old, which also passes). "First patched" field UNVERIFIED (advisory API not read) |
| Override works | with `"mysql2": "3.25.0"` in `overrides` and `npm update mysql2 --ignore-scripts`: `npm ls mysql2` shows `3.25.0 overridden`; `npm audit --omit=dev` prints "found 0 vulnerabilities" |
| Lockfile change | 11 added, 24 removed lines: `node_modules/mysql2` version, resolved, integrity and its dependency list; `named-placeholders` entry removed; `sql-escaper` 1.5.2 -> 1.10.3 (18 days old, passes the age rule). No other package |
| Lockfile method | same trap as D089: use `npm update mysql2 --ignore-scripts`, not `--package-lock-only` |

## Architecture

- **Components:** root `package.json` (`overrides`), `package-lock.json`, `tools/approved-dependencies.json`, docs. No application code, schema, API or permission change. `apps/*/package.json` unchanged (option (a) unavailable).
- **Data flow:** npm resolves `mysql2` to 3.25.0 for prisma's exact 3.24.4 pin. Prisma 7.10.1 is unchanged.
- **Checker:** `tools/check-deps.mjs` already fails when root `overrides` differs from the approved list's `overrides`. So the new override must be added to `tools/approved-dependencies.json`, otherwise `npm run check:deps` fails. No change to `check-deps.mjs` or its test is needed.
- **Removal rule:** delete the override when prisma ships a release whose own pin of mysql2 is >= 3.25.0 (or drops it), in its own approved slice.

## Tasks (agent: Code for all; one commit per task, each starting with `FS-04b`)

1. **Override and lockfile.** Files: `package.json`, `package-lock.json`. Add `"mysql2": "3.25.0"` to `overrides`, run `npm update mysql2 --ignore-scripts` (never `npm audit fix --force`). Check: lockfile diff limited to mysql2, `named-placeholders` and `sql-escaper` entries; `npm ls mysql2` 3.25.0 only; `npm audit --omit=dev` 0 high or critical; `node tools/audit-exceptions.mjs` exit 0.
2. **Approved list.** File: `tools/approved-dependencies.json`: add `overrides.mysql2` = `{ "version": "3.25.0", "reason": "...", "decision": "<see Leo decides>" }` in the format of the existing `effect` entry. Check: `npm run check:deps` exit 0.
3. **Compatibility proof** (no file change). `npm ci`, `npm run build` (includes `prisma generate`), `npm test`, `npm run test:db`, lint, typecheck, `lint:layers`, `check:deps`. Confirm the pg adapter path still works (test:db). Any failure caused by mysql2 3.25.0: stop with `BLOCKED — REASON — DECISION REQUIRED`; no prisma bump.
4. **Docs and report.** Files: `docs/CHANGELOG.md`, `docs/PROJECT-STATE.md` (override line, open item "remove the mysql2 override when prisma ships a fix", merge order: this PR, then PR #194 merges updated `main`), `docs/PLAN.md` §15 note only if it lists an audit open item. This plan's Status section. End-of-slice report of at most 10 lines with `Plan check: N of N request items covered`.

Model plan: build sonnet; review opus (hard stop: Risk: high, lockfile, dependency policy file); fix sonnet, opus on a second attempt.

## Leo decides

1. **Record the override in `tools/approved-dependencies.json`?** The request's file list omits `tools/`, but `npm run check:deps` (an acceptance item) fails without it (D089 precedent).
   - Option A (recommended): add the entry, with no new D-number; the commit message and CHANGELOG cite issue #195.
   - Option B: add the entry and a short decision D090 in `docs/DECISIONS.md` (as D089 did).
   - Option C: no entry; `check:deps` stays red. Not recommended.
2. **Version.** 3.25.0 is the first stable release above the advisory range (22 days old). Recommended. The alternative is waiting for a stable 3.24.7, which has no date.

## Tests

- Tooling: npm scripts, Node test runner, Jest, Postgres 16 service in CI.
- "Tests pass" means exit 0 for: `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm run test:db`, `npm audit --omit=dev` (no high or critical) and `node tools/audit-exceptions.mjs`.
- CI `test` and `e2e` green on the exact head, including the production audit step. No file mode 100755 added.
- `test:db` needs Postgres; if it cannot run locally, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/fs-04b-mysql2-audit`, from `main`.
- Merge method: merge commit, never squash. Risk: high: Lead verdict (Opus) on the exact head with `Request check: N of N`, Code's `Plan check: N of N`, green CI, the owner proxy audit `PASS`, then the merge as the request states (Proxy under Rules v2, Leo's option B). Delete the branch after.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: package.json, package-lock.json, tools/approved-dependencies.json, docs/CHANGELOG.md, docs/PROJECT-STATE.md, docs/PLAN.md, docs/DECISIONS.md, docs/plan-fs-04b-mysql2.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | readiness.py |
| Loop labels, skill, Autopilot form | READY | readiness.py |
| CI workflows | READY | `ci.yml` is not changed |
| mysql2 3.25.0 on npm, 0 production advisories with override | READY | Lead's scratch run |
| Advisory "first patched" field | UNVERIFIED | implied by range <= 3.24.6 and the 0-advisory audit |
| Lockfile method | READY | `npm update mysql2 --ignore-scripts` |
| `test:db` Postgres | UNVERIFIED locally | READY in CI |
| `tools/approved-dependencies.json` outside the request's file list | NEEDS SETUP | Leo decides, item 1 |
| New external service, hosting, migrations | NOT REQUIRED | none |

Owner checklist: answer "Leo decides" item 1 (A, B or C) with `APPROVED`; no other manual step.

APPROVED by Leo on 2026-12-21 (L1 = A, L2 = mysql2 3.25.0)

## Status

- Built. Tasks 1, 2 and 4 committed; task 3 run locally: `npm ci`, lint, typecheck, `lint:layers`, `check:deps`, `build` (includes `prisma generate`), `npm test` exit 0; `npm audit --omit=dev` 0 vulnerabilities; `node tools/audit-exceptions.mjs` exit 0; lockfile diff limited to mysql2, named-placeholders and sql-escaper.
- `npm run test:db` could not run locally (no Postgres); CI is the evidence.
- Review round 1 ([MAJOR], PR #196): `npm update mysql2` had resolved `sql-escaper` to 1.10.5 (published 2026-12-12, 9 days old), which broke the two-week age rule. Fixed by relocking only that lockfile entry to 1.10.3 (published 2026-12-03, 18 days old, inside mysql2's `^1.10.0` range); version, resolved URL and integrity are taken from the npm registry. No waiver and no new override. Running `npm update mysql2` again could bring the newer version back.
- Open: remove the override when prisma ships a fix.

