# Plan: fs-40-auditfix

Issue #259. Task ID for commits: `FS-40-AUDITFIX`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

Make CI `test` green again. The step "Audit all dependencies" (`node tools/audit-exceptions.mjs`) fails on the new high advisory GHSA-2xrw-5p2q-h55j in `js-yaml` 3.0.0 - 3.15.2 (dev-only, transitive through the jest tooling). The fix is a non-breaking, lockfile-only bump. No allowlist entry, no new dependency, no `package.json` change.

- Users: Leo (owner), tablet or phone only; Lead and Code tasks reading CI.
- Out of scope: `npm audit fix --force` (it would bump jest to a breaking major), allowlist entries, API, web, schema, permission, scoring or config changes, new dependencies, the remaining moderate `minimatch` advisories (below the CI threshold), B1, secrets, accounts, real personal data, deploy.
- Success: `npm audit` shows no high or critical advisory for all dependencies; CI `test` and `e2e` green on the exact head; the lockfile diff touches only `js-yaml` and its directly related entries.
- Stop rule: if the lockfile bump alone cannot clear the advisory (it would need a `package.json` change or a breaking major), stop and report `BLOCKED — REASON — DECISION REQUIRED`.

## Tasks

1. **Before audit.** From updated `main`, run `npm ci`, then `npm audit` and `npm audit --omit=dev`; keep both summaries for the PR text. Check: the report names GHSA-2xrw-5p2q-h55j on `js-yaml`.
2. **Lockfile bump.** Run exactly `npm audit fix` (never `--force`). Check: `git diff --stat` lists `package-lock.json` only; `package.json` and every workspace `package.json` are unchanged; if any other file changes, revert it and stop.
3. **Lockfile diff review, line by line.** Check: only `version`, `resolved` and `integrity` lines of `js-yaml` (and its direct parent entries, if npm must move them) change; no package is added or removed; every `resolved` URL still starts with `https://registry.npmjs.org/`; `npm run check:deps` still passes.
4. **After audit and checks.** Run `npm audit` (no high or critical), `node tools/audit-exceptions.mjs` (exit 0, still no allowlist entry), then `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`. Check: all exit 0; the before and after audit summaries are pasted in the PR.
5. **Status docs.** `docs/PROJECT-STATE.md` (slice row, paragraph, "Recently merged" and "Next slices"), `docs/CHANGELOG.md` one line, `docs/PLAN.md` §15 note, and this plan's Status section. Check: additions only; no file mode 100755 in the tree (`git ls-files -s | grep ^100755` is empty).

Commits: one per task group, `FS-40-AUDITFIX: <what>`.

Model plan: build sonnet; review opus (Risk: high, dependency lockfile, supply chain); fix sonnet, opus on a second attempt.

## Tests

- `npm audit` before and after, pasted; after shows no high or critical for all dependencies.
- `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` exit 0; `npm run test:db` is not needed (the database is not touched).
- CI `test` and `e2e` are green on the exact head: this is the proof the audit step passes.
- `git diff --name-only origin/main...HEAD` lists only files in scope.
- Cloud limit: `npm audit` and `npm ci` need registry access; if blocked in the session, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/fs-40-auditfix`, from `main`. Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Merge conditions: the Lead's APPROVED verdict (Opus) on the exact head, stating what was checked in the lockfile diff, with `Request check: N of N`; Code's `Plan check: N of N`; CI green on that head; the proxy audit posts `PASS`; Leo taps Merge himself (Risk: high, D084).
- Commits: `FS-40-AUDITFIX: <what>`.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: package-lock.json, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/plan-fs-40-auditfix.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | readiness.py |
| CI workflows | READY | 3 workflows |
| `npm audit` and `npm ci` registry access in the session | UNVERIFIED | CI is the evidence if blocked |
| Rulesets, branch protection | NOT REQUIRED | `loop_gh.py merge` is the gate |
| New dependency, credentials, hosting, database, migrations, browser tests | NOT REQUIRED | none used |

Owner checklist: reply `APPROVED`; after the Lead's APPROVED verdict and the proxy `PASS`, tap Merge yourself.

APPROVED by lheiiyy on 2026-12-31

## Status

Built. Deviation: plain `npm audit fix` also changed `@eslint/config-array`, `babel-plugin-istanbul`, `brace-expansion` and added two packages, so it was reverted and `npm update js-yaml --package-lock-only` was used (only js-yaml, 3 lines). Before: 30 vulnerabilities (29 moderate, 1 high). After: 29 moderate, 0 high. `audit-exceptions` passes; lint, typecheck, build and `npm test` pass. CI on the exact head is the final proof.
