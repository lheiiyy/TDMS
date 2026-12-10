# Plan: fs-04-ssl

Issue #140. Task ID for commits: `FS-04-SSL` (every commit, the plan commit included, starts with it). A fix of open item (a) of FS-04 (D082, `docs/plan-fs-04.md`), its own slice (not a ROADMAP row). Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.

## Goal

Accept `sslmode=verify-full` as well as `sslmode=require` in the startup rule for `DATABASE_URL`, and nothing else.

## 1. Business plan

- Problem: outside development and test, the startup rule accepts only `sslmode=require` in `DATABASE_URL`. The `pg` driver warns that `require` will be weaker in `pg` 9, so `sslmode=verify-full` must also be accepted before real data exists.
- Users: Leo (owner, sets staging values); the API at start.
- Value: Leo can move staging to `verify-full` later without a code change.
- Scope (request items, N = 5 for the D083 `Plan check`):
  1. Startup rule accepts `sslmode=require` or `sslmode=verify-full`; every other case is refused exactly as now (no `sslmode`, `disable`, `allow`, `prefer`, `verify-ca`, `localhost`, a `-pooler` host, a missing or non-`postgresql://` string).
  2. A refusal names the setting and never the connection string or any part of a password (existing behaviour; kept and tested).
  3. No setting changes: staging keeps `require`; switching the Render value to `verify-full` is a later step for Leo after a staging check. No change to `render.yaml`, any environment file or the `pg` version.
  4. Tests in `apps/api/src/startup/load-config.spec.ts`: `verify-full` accepted, each refused mode refused, no part of the string in the refusal. No new dependency.
  5. Docs: `docs/STAGING.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this plan file.
- Out of scope: Render Blueprint entry for the web site, bootstrap without `PORT`, the Node 20 warning, any change to Render, Neon or `render.yaml`, a `pg` upgrade, any schema, permission or API change, FS-17, FS-18.
- Success: a `verify-full` URL starts the API; all refused cases still exit 1 with a value-free message.
- Risks: a security setting. The check must stay strict (exact match on two values, no `verify-ca`, no case tolerance beyond today's trim). Effort: small, 3 code files and 3 docs.

**Scope deviation to confirm (Leo's `APPROVED` covers it).** The request names `apps/api/src/startup/` as the place of the rule, but the rule itself is the pure function `validateConfig` in `packages/shared/src/config-rules.ts` (FS-04 PR 1; rules stay pure and shared). `load-config.ts` only calls it, so the change cannot be made in `apps/api/src/startup/` alone. This plan therefore also touches `packages/shared/src/config-rules.ts` and `packages/shared/src/config-rules.test.ts` (the rule's own vectors). No other file of `packages/shared` changes. If Leo does not want that, reply `REVISE:`.

## 2. Architecture

- Component: `validateConfig` in `packages/shared/src/config-rules.ts` (pure, no I/O). Today `url.searchParams.get('sslmode') !== 'require'` gives problem code `SSL_REQUIRED`.
- Change: accept when `sslmode` is exactly `require` or `verify-full`; otherwise the same `SSL_REQUIRED` problem. The code name `SSL_REQUIRED` stays (no consumer change); the message text becomes `must carry sslmode=require or sslmode=verify-full outside development and test.` The description string of the `DATABASE_URL` setting is updated the same way.
- Data flow unchanged: `load-config.ts` -> `validateConfig` -> one line per refused setting, name and reason only, never the value.
- Relaxed environments (`development`, `test`) are unchanged: no `sslmode` check there.
- Schema changes: none. Integration points: none. Migration path: none.
- Decisions: keep the problem code `SSL_REQUIRED` (renaming would change the exit-line format for no gain); exact string match (a case variant such as `VERIFY-FULL` stays refused, as `REQUIRE` is today).

## 3. Tasks

Model plan: build sonnet; review opus (hard stop: Risk: high); fix sonnet, opus on a second attempt

1. Rule (Code). Edit the sslmode check and its message in `packages/shared/src/config-rules.ts` as in section 2. Check: `npm run test -w packages/shared` passes after task 2.
2. Rule vectors (Code, test first). In `packages/shared/src/config-rules.test.ts`: `verify-full` gives no problem; the existing refused modes (missing, `disable`, `prefer`) stay `SSL_REQUIRED`; add `allow`, `verify-ca` and `VERIFY-FULL` (case) refused; localhost and `-pooler` hosts with `verify-full` still refused; non-`postgresql://` still `FORMAT`; no message contains the password or the string. Check: tests fail without task 1 and pass with it.
3. Startup tests (Code). In `apps/api/src/startup/load-config.spec.ts`: a `verify-full` URL is accepted (returns the config, no exit); each refused mode (no `sslmode`, `disable`, `allow`, `prefer`, `verify-ca`, `localhost`, `-pooler` host, missing, non-`postgresql://`) exits 1 with the setting name and no part of the URL or the password in the written lines. Check: `npm run test -w apps/api` passes.
4. Docs (Code). `docs/STAGING.md`: the three `sslmode=require` rule lines (table row, Neon step, migration step) and the closing TLS mode line say both modes are accepted, `require` is the current staging value and `verify-full` is the target, to be set by Leo in Render after a staging check. `docs/PROJECT-STATE.md`: close FS-04 item (a) (also in the "Next slices" and follow-up lines); keep (b), (c), (d), (e); under Open follow-ups add one line each, owner Leo: the two MINOR notes of the FS-15-IDENT verdict, issue #137 (a very long short name is clipped without a `title`; an empty short name gives an empty decorative avatar); keep the existing iPhone and WebKit lines. `docs/CHANGELOG.md`: one entry. Check: each file names FS-04-SSL and says that no setting, `render.yaml` or `pg` version changed.
5. Verify (Code). Run the full acceptance list below and put the results in the phase 2 result.

Commits (all start with `FS-04-SSL`): one for the plan (this file), then one for tasks 1 and 2 (rule and vectors), one for task 3, one for task 4.

## 4. Tests

- Tooling: node:test in `packages/shared` and the existing API test runner in `apps/api`. No new dependency, no database, no browser. `npm run test:db` is not run (the database is not touched).
- "Tests pass": `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build` exit 0; CI green on the exact head; `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: a real Neon connection with `verify-full`; that is Leo's later staging check.

## 5. Merge plan

- Branch: `claude/fs-04-ssl-build` (this plan is on `claude/fs-04-ssl`). Merge method: merge commit. One PR.
- Conditions: the owner's `APPROVED`; an Opus Lead verdict on the exact head with `Request check: N of N`; green checks on that head; the owner proxy audit `PASS`; Leo taps Merge himself (D084).
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: apps/api/src/startup/load-config.spec.ts, packages/shared/src/config-rules.ts, packages/shared/src/config-rules.test.ts, docs/STAGING.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-04-ssl.md

## 6. Readiness

| Item                                                        | Status                              | Evidence                                                                       | Who                        |
| ----------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------ | -------------------------- |
| Repository, loop labels, skill, CI workflows, merge commits | READY                               | readiness check, 0 open PRs                                                    | Lead                       |
| Rulesets                                                    | UNVERIFIED                          | a private repo on a free plan cannot read them; `loop_gh.py merge` is the gate | Leo                        |
| Database, migrations, connectors, secrets, hosting          | NOT REQUIRED                        | rule and docs only; no deploy                                                  | none                       |
| Browser tests                                               | NOT REQUIRED                        | no web change                                                                  | none                       |
| External APIs and costs                                     | NOT REQUIRED                        | none                                                                           | none                       |
| Render value `sslmode=verify-full`                          | NEEDS SETUP (later, not this slice) | staging stays on `require`                                                     | Leo, after a staging check |

Checklist for Leo by hand: (1) reply `APPROVED`, or `REVISE:` if the two extra `packages/shared` files are not acceptable; (2) at the end, tap Merge yourself (Risk: high); (3) later and separately, change `DATABASE_URL` in Render to `sslmode=verify-full` after checking staging.

APPROVED by Leo on 2026-12-10 (issue #140).

## Status

Built. Rule and vectors, startup tests and docs done; the `packages/shared` and `apps/api` suites pass. Decisions: problem code `SSL_REQUIRED` kept, exact match (no case tolerance). Build branch is `claude/fs-04-ssl` (the plan PR #141 branch), not `claude/fs-04-ssl-build`.
