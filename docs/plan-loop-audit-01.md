# Plan: loop-audit-01

Issue #116. Task ID for commits: `LOOP-AUDIT-01` with advisory `GHSA-ghv9-86vm-4v8m`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval. Repo identity: lheiiyy/tdms (matches the request).

## Goal

- **Problem.** `main` CI fails at "Audit production dependencies" (`npm audit --omit=dev`) since 2026-12-01 (merge 0afa102, PR #115). Advisory GHSA-ghv9-86vm-4v8m (cross-spawn 7.0.0 to 7.0.6, critical, command injection on Windows batch files). Chain: `@prisma/client@7.10.1` > `prisma` > `@prisma/dev` > `foreground-child` > `cross-spawn` 7.0.6. FS-16 changed no dependency; the advisory is new.
- **Fix.** Lockfile-only bump of `cross-spawn` to 7.1.2. No new package, no change to an approved direct dependency, no major version, no code change.
- **Out of scope:** any other advisory, any prisma upgrade, any code change, `tools/approved-dependencies.json` (unless `check:deps` demands it; then stop and ask), `.github/`.
- **Success:** `npm ci` then `npm audit --omit=dev` exit 0; all checks green; diff limited to `package-lock.json` plus docs.
- **Risks:** (a) cross-spawn 7.1.2 was published 2026-11-29, so it is under two weeks old (the two-week rule is for direct dependencies; Code states this in the PR and Leo's APPROVED covers it as the advisory fix). (b) A minor bump could break Prisma tooling: `npm run test:db` and the build prove it; any failure is BLOCKED. (c) The fallback, a root `overrides` pin, is used only if the bump is impossible, with a decision note in `docs/DECISIONS.md`.
- **Pre-check by the Lead (scratch copy, nothing committed):** `npm ci`, then `npm update cross-spawn --ignore-scripts` changed only 3 lines of `package-lock.json` (`version` 7.1.2, `resolved`, `integrity` of `node_modules/cross-spawn`); `npm audit --omit=dev` then printed "found 0 vulnerabilities". 7.1.2 depends on `which ^2.0.1`, `path-key ^3.1.0`, `shebang-command ^2.0.0`, all already locked. Declared ranges (`^7.0.3`, `^7.0.6`) accept it, so no `package.json` change.

## Tasks (agent: Code; one commit each, each citing LOOP-AUDIT-01 and GHSA-ghv9-86vm-4v8m)

1. **Lockfile bump.** File: `package-lock.json`. Run `npm update cross-spawn --ignore-scripts` (never `npm audit fix --force`). Check: `git diff` shows only cross-spawn `version`, `resolved`, `integrity`; `npm ls cross-spawn` shows 7.1.2 only; `npm audit --omit=dev` exit 0.
2. **Proof of compatibility** (no file change). `npm ci`, lint, typecheck, `lint:layers`, `check:deps`, `npm run build`, `npm test`, `npm run test:db`. Check: all exit 0; results pasted in the PR.
3. **Docs.** Files: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, this plan's Status section. Advisory ID and version recorded. Check: `git diff` of these only.

Model plan: build sonnet; review sonnet (lockfile-only patch of a transitive tool dependency, normal risk); fix sonnet, opus on a second attempt.

## Tests

- "Tests pass" means exit 0 for `npm audit --omit=dev` (0 advisories), `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm run test:db`.
- CI green on the exact head, including the audit step.
- `git diff --name-only origin/main...HEAD` lists only files in scope.
- Cloud limit: `test:db` needs Postgres; if it cannot run locally, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/loop-audit-01`, from `main`. Merge method: merge commit, never squash (D073). Delete the branch after.
- Merge conditions: Lead's APPROVED on the exact head with `Request check: N of N`; Code's `Plan check: N of N`; CI green on that head; every `merge` gate (D084).
- Release policy: no deploy.
- Commits: `fix(LOOP-AUDIT-01): ...`
- Risk: normal
- CI required: yes
- Files in scope: package-lock.json, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-loop-audit-01.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, labels, skill, form, CI, merge method | READY | readiness.py |
| cross-spawn 7.1.2 on npm, 0 advisories after bump | READY | Lead's scratch run |
| Lockfile method | READY | `npm update cross-spawn --ignore-scripts` |
| `test:db` Postgres | UNVERIFIED locally | READY in CI, which is the evidence |
| Rulesets / branch protection | UNVERIFIED | private free plan; `loop_gh.py merge` is the gate |
| New service, hosting, migrations | NOT REQUIRED | none |

Owner checklist: reply `APPROVED` (or `REVISE:`). Risk is normal, so Code merges after the Lead's verdict and green CI.

APPROVED by lheiiyy on 2026-12-01

## Status

- Built: `cross-spawn` 7.0.6 -> 7.1.2 in `package-lock.json` only (3 lines). `npm ls cross-spawn`: 7.1.2 deduped.
- Results (local, Node 22): `npm audit --omit=dev` 0 vulnerabilities; `npm run lint`, `typecheck`, `lint:layers`, `check:deps`, `build`, `npm test` all exit 0.
- `npm run test:db`: not run locally (no Postgres in the cloud run); CI is the evidence.
- Decision: no `overrides` entry needed. cross-spawn 7.1.2 is under two weeks old; accepted in the plan approval as the advisory fix.
