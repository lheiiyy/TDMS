# Plan: fs-04-bp

Issue #144. Task ID for commits: `FS-04-BP` (every commit, the plan commit included, starts with it). A fix of an open item of FS-04 (D082, D090, D092, `docs/plan-fs-04.md`), its own slice (not a ROADMAP row). Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Request items, N = 5 for the D083 `Plan check`: (1) web entry in `render.yaml`; (2) web settings carry no value; (3) API entry unchanged; (4) a check of `render.yaml` in the test set; (5) docs.

## Goal

Describe the staging web static site `tdms-web-staging` in `render.yaml`, using only values that `docs/STAGING.md` already states, so its settings can be reviewed and recreated from the repository. Nothing in Render, Neon or any live setting is changed.

## Tasks

Model plan: build sonnet; review opus (hard stop: Risk: high); fix sonnet, opus on a second attempt

1. Test first (Code). New `tools/render-blueprint.test.mjs`, a plain text check (no YAML parser, no new dependency; node:test). It proves: both services `tdms-api-staging` and `tdms-web-staging` exist; every `envVars` entry has `sync: false` and no `value:` line anywhere in the file; the web entry has `type: web`, `runtime: static`, `autoDeployTrigger: checksPass` and the rewrite rule `/api/*` to `https://tdms-api-staging.onrender.com/api/*`; the API entry block keeps exactly the keys and values it has on `main` today (guard for request item 3). Wire it into `npm run test:tools` in the root `package.json` (one-line change, see the deviation below). Check: it fails before task 2 and passes after.
2. Blueprint (Code). In `render.yaml` add one entry after the API entry, with these values from `docs/STAGING.md` (section L3 and the rewrite line of the FS-16 checklist): `type: web`, `name: tdms-web-staging`, `runtime: static`, `region: singapore`, `plan: free`, `branch: main`, `autoDeployTrigger: checksPass`, `buildCommand: npm ci && npm run build -w packages/shared && npm run build -w apps/web`, `staticPublishPath: apps/web/dist`, `routes` with one rewrite from `/api/*` to `https://tdms-api-staging.onrender.com/api/*`, and `envVars` `VITE_API_BASE_URL` and `NODE_VERSION`, each `sync: false`. The file header comment is extended to name the web entry. The API entry is not touched. Check: the task 1 test passes; `git diff` shows no change inside the API entry.
3. Docs (Code). `docs/STAGING.md`: the `render.yaml` sentence under Settings, the Web line and the "not in `render.yaml`" line under "How a deploy happens", and L3 step 5 say the site is now described in `render.yaml`; add Leo's one manual step (in Render, sync or re-link the Blueprint only when Leo chooses, after a staging check; never automatic; this slice changes no live service setting). `docs/PROJECT-STATE.md`: close the matching FS-04 open item and the "Next slices" mention; keep the other open items. `docs/CHANGELOG.md`: one entry. This plan file gets its Status section. Check: each doc names FS-04-BP and says no live setting changed.
4. Verify (Code). Run the acceptance list in Tests and put the results and `Plan check: 5 of 5 request items covered` in the phase 2 result.

Commits (all start with `FS-04-BP`): the plan, then one for task 1 (test, red), one for task 2 (blueprint, green), one for task 3 (docs).

Open points Code must not guess (stop rule, `BLOCKED — REASON — DECISION REQUIRED`):

- The request names `region: singapore` and `plan: free` for the static entry. If Render's Blueprint reference does not accept either key for `runtime: static`, or names a different key for the publish folder or the rewrite rule, Code reports BLOCKED with the reference line instead of guessing.
- `STAGING.md` states `NODE_VERSION` as `22.12.0` and `VITE_API_BASE_URL` as the web site's own address. Both stay out of the file (`sync: false`, request item 2); the values are not written anywhere new.

Scope deviation to confirm (Leo's `APPROVED` covers it): the request limits the diff to `render.yaml`, "the test or script", the docs and the plan file. A test in `tools/` runs in `npm test` only if it is listed in `test:tools`, so the root `package.json` changes by one line (the file path added to that script). No dependency, no other script changes. If Leo does not want that, reply `REVISE:`.

## Tests

- Tooling: node:test in `tools/` (plain text check of `render.yaml`). No new dependency, no database, no browser, no deploy. `npm run test:db` is not run.
- "Tests pass": `npm ci`, `npm test`, `npm run lint`, `npm run check:deps` and `npm run build` exit 0; CI green on the exact head; no file mode 100755; `git diff origin/main` stays inside Files in scope. The new test is red before task 2 and green after.
- Cannot run in a cloud session: a real Blueprint sync in Render, and the Render Blueprint validator. That is Leo's later manual step, after a staging check.

## Merge plan

- Branch: `claude/fs-04-bp`. Merge method: merge commit. One PR (title starts `FS-04-BP`, body `Refs #144`).
- Conditions: the owner's `APPROVED`; an Opus Lead verdict on the exact head with `Request check: 5 of 5 items done`; green checks on that head; the owner proxy audit `PASS`; Leo taps Merge himself (D084). Never merged by the loop.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: render.yaml, tools/render-blueprint.test.mjs, package.json, docs/STAGING.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-04-bp.md

## Readiness

| Item                                                        | Status                             | Evidence                                                                                                         | Who                         |
| ----------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Repository, loop labels, skill, CI workflows, merge commits | READY                              | readiness check, 0 open PRs                                                                                      | Lead                        |
| Rulesets                                                    | UNVERIFIED                         | a private repo on a free plan cannot read them; `loop_gh.py merge` is the gate                                   | Leo                         |
| Database, migrations, connectors, credentials               | NOT REQUIRED                       | file and docs only; no value in the blueprint                                                                    | none                        |
| Browser tests, external APIs and costs                      | NOT REQUIRED                       | none                                                                                                             | none                        |
| Hosting (Render)                                            | NEEDS SETUP (later, not this slice) | Blueprint sync is Leo's manual step; key names for a static site are checked by Code against Render's reference | Leo, after a staging check  |

Checklist for Leo by hand: (1) reply `APPROVED`, or `REVISE:` if the one-line `package.json` change is not acceptable; (2) at the end, tap Merge yourself (Risk: high); (3) later and separately, in Render sync or re-link the Blueprint only when you choose, after a staging check.

APPROVED by Leo (owner) on 2026-12-10

## Status

Built on branch `claude/fs-04-bp`. Commits: plan, test (red: 3 of 4 failed), blueprint (green: 4 of 4), docs. Blueprint keys `region: singapore` and `plan: free` on the static entry are kept as the request names them; they could not be checked against Render's reference from the cloud session (render.com is blocked), so Leo's Blueprint sync is also the validation, and if Render refuses either key it is removed in a follow-up. No live setting changed.
