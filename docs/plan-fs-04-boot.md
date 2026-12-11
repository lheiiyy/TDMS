# Plan: fs-04-boot

Issue #146. Task ID for commits: `FS-04-BOOT`. This is a fix slice (the third small slice after FS-04-SSL and FS-04-BP), not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity checked: `lheiiyy/tdms`. One PR.

## Goal

- Problem: the one-off `bootstrap-admin` script validates its settings with the API startup rule (`configRules.validateConfig`), so it refuses to run unless `PORT` is set, although it never listens on a port. `docs/STAGING.md` makes Leo pass a made-up `PORT=3000`.
- Users: Leo (owner), who runs the script once on his own computer.
- Value: one fewer meaningless setting in the runbook; fewer chances of a typo.
- Scope: the script only; its tests; the runbook and status docs.
- Out of scope: the API startup rule, `apps/api/src/startup/`, `packages/shared` behaviour, Render, Neon or any live setting, the Node 20 warning slice, FS-17, FS-18, any schema, permission or API change, dependencies.
- Success: the script runs without `PORT`; a given but invalid `PORT` is still refused; every other setting is refused as now; the API still refuses to start without a valid `PORT`.
- Risks: the script creates the first administrator and validates configuration, so a wrong change could weaken a check (hence Risk: high). Mitigation: the change is one line of input preparation; the shared rule is untouched; tests cover each setting.
- Effort: small, 3 commits.

## Architecture

- Component: `apps/api/src/scripts/bootstrap-admin.ts`, function `runCli`, the non-production branch that calls `configRules.validateConfig(env)`.
- Data flow: before validating, the script builds a copy of `env` in which a missing or blank `PORT` is replaced by the fixed internal value `'1'`; a `PORT` that is present and non-blank is passed through unchanged, so the shared rule still refuses an invalid one with its own one-line message (setting name only, never the value). The script then reads only `databaseUrl` from the result; the port value is never used.
- Key decisions: (1) validate with a fixed internal value, not a new option on the shared rule, because the issue requires `packages/shared` and `apps/api/src/startup/` to stay unchanged and this needs no change outside the script. (2) Present-but-blank `PORT` counts as absent (the shared rule treats blank as missing; the script does not need it). (3) The production branch of the script is untouched (it already checks `DATABASE_URL` only).
- Schema, API, permissions: no change. No new dependency.

## Tasks

1. Script (Code, sonnet): in `runCli`, default a missing or blank `PORT` to a fixed internal value before `validateConfig`, with a short comment saying why; no other change. Files: `apps/api/src/scripts/bootstrap-admin.ts`. Check: `git diff` of this file is a few lines inside `runCli`; `git diff --stat` shows nothing under `apps/api/src/startup/` or `packages/shared/`.
2. Tests (Code, sonnet; write the failing cases first, then task 1 makes them pass): in `apps/api/src/scripts/bootstrap-admin.int.spec.ts`: add a case "runs without PORT" (exit 0, one user created); add "an invalid PORT is still refused" (for example `PORT: 'abc'`: exit 1, the error output names `PORT`, no user written, and the invalid value does not appear in the output); change the existing `refuses an invalid configuration without echoing a value` example from a missing `PORT` to a missing `WEB_ORIGIN` (exit 1, names `WEB_ORIGIN`, no value echoed). Point to `apps/api/src/startup/load-config.spec.ts` (the case "exits 1 and names every missing setting when nothing is set" lists `PORT`) as the proof that the API rule still refuses a missing `PORT`; add one small API-rule case there only if it does not already assert `PORT` alone. Files: `apps/api/src/scripts/bootstrap-admin.int.spec.ts`, `apps/api/src/startup/load-config.spec.ts` only if needed (test file only, no behaviour change). Check: `npm run test:db` and `npm test` exit 0.
3. Docs (Code, sonnet): `docs/STAGING.md`: remove `PORT=3000` from both bootstrap command examples (bash line and the PowerShell `$env:PORT` set and `Remove-Item Env:PORT` lines), change step 2 to list `APP_ENV`, `DATABASE_URL` and `WEB_ORIGIN` and say that `PORT` is not needed for the script (if it is set it must still be valid). `docs/PROJECT-STATE.md`: update the Next slices line (bootstrap without `PORT` done) and close the matching open item, keeping the others. `docs/CHANGELOG.md`: one line. This plan file: Status section. Files: `docs/STAGING.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/plan-fs-04-boot.md`. Check: `grep -n "PORT" docs/STAGING.md` shows only the Render-sets-it row and the new "not needed" sentence; the roadmap page parser test in `npm test` passes.

Commits: one per task, each `FS-04-BOOT: <what changed>`; the plan commit also starts with `FS-04-BOOT`. One push.

Model plan: build sonnet; review opus (Risk: high, bootstrap and configuration validation); fix sonnet, opus on a second attempt

## Tests

- `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps` and `npm run build` exit 0.
- `npm run test:db` exits 0 (needs `TEST_DATABASE_URL` and the Postgres 16 service; CI has it; locally see `.env.example` and `docker-compose.yml`). If a cloud session has no Postgres, Code says so and CI on the exact head is the proof.
- The tests listed in task 2 cover: no `PORT` succeeds; invalid `PORT` refused without echoing the value; a missing `WEB_ORIGIN` refused; the API rule still refuses a missing `PORT`. The existing cases for `DATABASE_URL` and `APP_ENV` stay and still pass. No new dependency.
- No file mode 100755. `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Phase 2 result carries `Plan check: 5 of 5`; the Lead verdict carries `Request check: 5 of 5` on the exact head with green CI (D083).

## Merge plan

- Branch: `claude/fs-04-boot`. Merge method: merge commit (D073, D084), never squash; delete the branch after the merge.
- Merge conditions: an approved Lead verdict on the exact head with the `Request check` line, green checks on that head, the Opus audit `PASS` from Leo's proxy session (CLAUDE.md, cross-audit step 4), and Leo's own Merge tap.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: docs/plan-fs-04-boot.md, apps/api/src/scripts/, apps/api/src/startup/load-config.spec.ts, docs/STAGING.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

## Readiness

| Item | Status |
|---|---|
| Repository, labels, CI, merge method, skill, form | READY |
| Rulesets / branch protection | UNVERIFIED (private repo on a free plan; the loop's `merge` is the only gate) |
| Postgres for `test:db` | READY in CI; NEEDS SETUP locally |
| Secrets, hosting, Render, Neon, browser tests, external APIs, new dependencies | NOT REQUIRED |

Owner checklist: reply `APPROVED`; after the Lead's verdict and the Opus audit, tap Merge yourself. Afterwards the `PORT=3000` in your own bootstrap command is no longer needed.

APPROVED by Leo (owner action on Leo's delegation) on 2026-12-11

## Status

Built on branch `claude/fs-04-boot`: script (`bootstrap-admin.ts`, 3 lines in `runCli`), tests (`bootstrap-admin.int.spec.ts`: runs without PORT, blank PORT, invalid PORT refused without echo, missing WEB_ORIGIN refused), docs. The API rule still refusing a missing `PORT` is covered by `apps/api/src/startup/load-config.spec.ts` ("exits 1 and names every missing setting when nothing is set" lists `PORT`), so that file is unchanged. Decision: fixed internal value `1`, no change to the shared rule. Test results: see the PR and CI.
