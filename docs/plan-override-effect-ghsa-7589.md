# Plan: override-effect-ghsa-7589

Issue #101. Task ID for commits: `FS-04` with advisory `GHSA-7589-6fvf-x4pw`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity: lheiiyy/tdms (matches the request).

## Goal

- **Problem.** CI step "Audit production dependencies (any advisory fails)" is red on `main` and on PR #94. Advisory GHSA-7589-6fvf-x4pw (effect <= 3.22.0, high, ReDoS in `Schema.TemplateLiteral`). Chain: prisma 7.10.1 -> @prisma/config 7.10.1 -> effect 3.20.0 (exact pin). `npm audit --omit=dev`: 3 high rows (effect, @prisma/config, prisma). The app does not use effect directly.
- **Users:** Leo (owner); Lead and Code tasks reading CI.
- **Value:** the production audit goes green again with no exception and no prisma change.
- **Scope:** root `package.json` `overrides` pin `effect` to `3.22.5`; lockfile change for effect only; record the override in the approved list and teach the checker to verify it (smallest change, `tools/` only); decision D089; PROJECT-STATE; CHANGELOG.
- **Out of scope:** upgrading or downgrading prisma (never `npm audit fix --force`), any other advisory, `.github/workflows/`, application code, `tools/audit-exceptions.mjs`, the production audit step (stays with no exception).
- **Success:** `npm audit --omit=dev` exits 0 with 0 advisories; `node tools/audit-exceptions.mjs` exits 0; CI green on the exact head.
- **Risks:** (a) effect 3.22.5 is 1 day old (published 2026-11-19); the two-week age rule is waived for this one pin by Leo's decision of 2026-11-20, recorded in D089. (b) A newer effect under an older @prisma/config could break `prisma generate` or the build: Task 3 proves it, and any failure is BLOCKED (no widening, no downgrade). (c) The override must be removed later (removal rule in D089).
- **Effort:** small: 5 tasks, one PR.

### Pre-checks done by the Lead (2026-11-20, scratch copy, nothing committed)

| Check | Result |
| --- | --- |
| effect 3.22.5 on the npm registry | yes: `npm view effect@3.22.5` shows it published 2026-11-19T21:22Z, integrity sha512-AdIU4llI...kmjpw== |
| Advisory names it as patched | the advisory range is effect <= 3.22.0, so 3.22.5 is outside it. The advisory API is blocked in this session; Code re-checks the patched version in the `npm audit --json` output. The exact "first patched" field is UNVERIFIED |
| effect 3.22.5 has no advisory | with the override applied, `npm audit --omit=dev` prints "found 0 vulnerabilities" |
| Its own dependencies add nothing new | 3.22.5 depends on `fast-check ^3.23.1` and `@standard-schema/spec ^1.0.0`, identical to 3.20.0 (both already locked) |
| Lockfile method | **Trap:** `npm install --package-lock-only` leaves the lockfile unchanged (it keeps the locked 3.20.0 and `npm ls` reports "invalid"); deleting the lock entry by hand drops effect and fast-check. Working command: edit `package.json`, then `npm update effect --ignore-scripts`. Result: 3 changed lines in `package-lock.json` (`version`, `resolved`, `integrity` of `node_modules/effect`), nothing else |

## Architecture

- **Components:** root `package.json` (`overrides`), `package-lock.json`, `tools/approved-dependencies.json`, `tools/check-deps.mjs` and its test, docs. No application code, schema, API or permission change.
- **Data flow:** npm resolves `effect` to the override for every parent, including @prisma/config's exact `3.20.0` pin. Prisma 7.10.1 itself is unchanged.
- **Checker (decision):** today `check-deps.mjs` ignores `overrides`, so the override would be unrecorded and unchecked. Smallest change: the approved list gains a top-level `overrides` object, `{ "effect": { "version": "3.22.5", "reason": "...", "decision": "D089" } }`; `findProblems` fails when the root `package.json` `overrides` differs from it (extra, missing, different version, or not an exact pin). A test covers each case. This is the "smallest change that lets the checker accept it" (request item 3).
- **Removal rule (in D089):** delete the override when prisma ships a release whose @prisma/config depends on effect >= 3.22.5 (or drops effect), by a lockfile update in its own approved slice.

## Tasks (agent: Code for all; one commit per task, each citing FS-04 and GHSA-7589-6fvf-x4pw)

1. **Override and lockfile.** Files: `package.json`, `package-lock.json`. Add `"overrides": { "effect": "3.22.5" }`, then run `npm update effect --ignore-scripts` (not `--package-lock-only`, never `npm audit fix --force`). Check: `git diff package-lock.json` shows only effect's version, resolved and integrity; `npm ls effect` shows 3.22.5 only; `npm audit --omit=dev` exit 0 with 0 advisories; `node tools/audit-exceptions.mjs` exit 0.
2. **Approved list and checker.** Files: `tools/approved-dependencies.json`, `tools/check-deps.mjs`, `tools/check-deps.test.mjs`. As in the Architecture section. Check: `npm run check:deps` exit 0; the new tests fail without the change and pass with it.
3. **Compatibility proof** (no file change). Run `npm ci`, `npm run build` (every workspace), `npx prisma generate` as the API build uses it, `npm test`, `npm run test:db` (with `TEST_DATABASE_URL`, Postgres 16), lint, typecheck, `lint:layers`. Check: all exit 0; paste the result lines in the Status section. Any failure caused by effect 3.22.5: stop with `BLOCKED — REASON — DECISION REQUIRED`; no widening, no prisma change.
4. **Docs.** Files: `docs/DECISIONS.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. D089 (next free number on `main`; PR #98 holds D087; the "continue from" line moves to D090): Leo's decision of 2026-11-20 (option 1), the facts above, the waived two-week rule for this one pin only, the removal rule. PROJECT-STATE: open item "remove the effect override when prisma ships a fix", and the merge order (this PR first, then #94 and #98 one at a time, each merging updated `main`, merge commit, no rebase, re-reviewed on its new head). One CHANGELOG line. Check: `git diff` of these three files only; D086 and D088 text unchanged.
5. **Plan Status and report.** This file's Status section with the test output; end-of-slice report of at most 10 lines with `Plan check: N of N request items covered`.

Model plan: build sonnet; review opus (hard stop: Risk: high, dependency policy file, lockfile, DECISIONS, security gate); fix opus, opus on a second attempt.

## Tests

- Tooling: npm scripts, Node test runner, Jest, Postgres 16 service in CI.
- "Tests pass" means exit 0 for: `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm run test:db`, `npx prisma generate`, `npm audit --omit=dev` (0 advisories) and `node tools/audit-exceptions.mjs`.
- CI on the exact head fully green, including the production audit step and the API Docker image build step.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Cloud limits: `npm audit` and `npm update` need registry access (worked in the Lead's session); `test:db` needs Postgres. If a step cannot run locally, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/override-effect-ghsa-7589`, from `main`.
- Merge method: merge commit (D073), never squash. Leo taps Merge himself (Risk: high, D084). Delete the branch after.
- Merge conditions: the Lead's APPROVED verdict (Opus) on the exact head with `Request check: N of N`; Code's phase 2 result with `Plan check: N of N`; CI green on that head; the proxy audit posts `PASS`.
- Order afterwards: #94 and #98 one at a time (each merges updated `main`, re-reviewed on its new head).
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: package.json, package-lock.json, tools/approved-dependencies.json, tools/check-deps.mjs, tools/check-deps.test.mjs, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-override-effect-ghsa-7589.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | readiness.py |
| Loop labels, skill, Autopilot form | READY | readiness.py |
| CI workflows | READY | `ci.yml` is not changed |
| effect 3.22.5 on npm, 0 advisories, no new transitive dependencies | READY | Lead's scratch run, the Goal section |
| Advisory's "first patched" field | UNVERIFIED | advisory API blocked here; implied by range <= 3.22.0 and the 0-advisory audit |
| Lockfile method | READY | `npm update effect --ignore-scripts`; `--package-lock-only` does not work |
| `test:db` Postgres | UNVERIFIED in Code's session | READY in CI, which is the evidence |
| Waiver of the two-week age rule | READY | Leo, 2026-11-20, recorded in D089 |
| Rulesets / branch protection | UNVERIFIED | private free plan; `loop_gh.py merge` is the gate |
| New external service, hosting, migrations | NOT REQUIRED | none |

Owner checklist: reply `APPROVED` (or `REVISE:`); after the Lead's Opus verdict and the proxy `PASS`, tap Merge yourself.

## Status

Built 2026-11-20 by Code. Tasks 1-5 done.

- T1: `git diff package-lock.json` = effect `version`, `resolved`, `integrity` only (3 lines). `npm ls effect`: 3.22.5 (overridden), single copy. `npm audit --omit=dev`: found 0 vulnerabilities, exit 0. `node tools/audit-exceptions.mjs`: exit 0.
- T2: `npm run check:deps` exit 0; `node --test tools/check-deps.test.mjs`: 10 pass; with the old checker 3 of the new tests fail.
- T3: `npm ci`, lint, typecheck, lint:layers, `npm run build` (includes `prisma generate`), `npm test` all exit 0. `npm run test:db`: UNVERIFIED locally (no Postgres in this session); CI is the evidence.
- T4: D089, PROJECT-STATE open item and merge order, CHANGELOG line.

APPROVED by Leo on 2026-11-20
