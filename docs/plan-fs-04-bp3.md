# Plan: fs-04-bp3

Issue #152. Task ID for commits: `FS-04-BP3` (every commit, the plan commit included, starts with it). A fix of FS-04-BP2 (issue #150, PR #151, merge commit c78281f), its own slice (not a ROADMAP row). Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Request items, N = 5 for the D083 `Plan check`: (1) remove `plan: free` from the `tdms-web-staging` entry only, API entry unchanged; (2) test: a static entry has neither a `region` nor a `plan` key, the API entry keeps `region: singapore` and `plan: free`, every other check kept, no new dependency; (3) docs (`STAGING.md` one line, `PROJECT-STATE.md`, `CHANGELOG.md`, this plan); (4) say plainly that Render may report a further error on the next sync, that it would be a further small fix, and that nothing else is removed speculatively; (5) no change to Render, Neon or any live setting.

## Goal

Remove the `plan: free` line from the `tdms-web-staging` static entry in `render.yaml` so Render's Blueprint sync can pass. Nothing in Render, Neon or any live setting changes.

## Business plan

- Problem: after PR #151 merged, Leo re-ran the Blueprint sync for `tdms-staging` and it failed again with `services[1].plan` - "no such plan free for service type web". `services[1]` is the `tdms-web-staging` static entry. The earlier region error is gone. This is the open caution recorded in FS-04-BP2.
- Users: Leo (owner), who re-runs the sync by hand.
- Value: the Blueprint can sync, so the web site settings are reproducible from the repository.
- Scope: delete one line from `render.yaml`; harden the existing test; record the cause in the docs.
- Out of scope: the Node 20 warning slice; the API entry (a Docker web service takes `plan: free` and `region: singapore`); `apps/` and `packages/`; dependencies; FS-17, FS-18; any change in Render, Neon or a live setting.
- Success: the Blueprint sync passes after Leo re-runs it; the test fails if a region or a plan returns on a static entry.
- Risks: Render may report a further error on the next sync. If it does, that is a further small fix and Leo reports the new error text. No other line is removed speculatively.
- Effort: small, one PR, four commits.

## Architecture

Config and test only. `render.yaml` is read by Render on Blueprint sync; `tools/render-blueprint.test.mjs` is a plain text check (node:test, no YAML parser, no new dependency). No schema, API, permission or dependency change. Decision: remove only the key Render named, because a guess about other lines would be an untested change to a hosting file. Static hosting has no plan to choose in the Blueprint.

## Tasks

Model plan: build sonnet; review opus (hard stop: Risk: high); fix sonnet, opus on a second attempt

1. Test first (Code). `tools/render-blueprint.test.mjs`: extend the static-entry check to prove the `tdms-web-staging` block (runtime static) has neither a `region` key nor a `plan` key, and the API-entry check to prove `region: singapore` and `plan: free` are present. Keep every other check. Check: the static no-plan check fails before task 2.
2. Blueprint (Code). `render.yaml`: remove the line `plan: free` from the `tdms-web-staging` entry only; the API entry does not change at all. Check: task 1 test passes; `git diff` shows exactly one removed line in `render.yaml`.
3. Docs (Code). `docs/STAGING.md`: one line: Render does not accept a region or a plan on a static site; static hosting has no plan to choose in the Blueprint. `docs/PROJECT-STATE.md`: record FS-04-BP3 and the cause, keep the other open items, state that a further Render error is possible. `docs/CHANGELOG.md`: one entry. This plan file gets its Status section. Check: each doc names FS-04-BP3 and says no live setting changed.
4. Verify (Code). Run the acceptance list in Tests; the phase 2 result carries `Plan check: 5 of 5 request items covered` and says plainly that Render may report a further error on the next sync.

Commits (all start with `FS-04-BP3`): the plan, then one each for tasks 1, 2 and 3.

## Tests

- Tooling: node:test in `tools/`, already wired into `npm run test:tools`. No database, browser or deploy; `npm run test:db` is not run.
- "Tests pass": `npm ci`, `npm test`, `npm run lint`, `npm run check:deps` and `npm run build` exit 0; CI green on the exact head; no file mode 100755; `git diff origin/main` stays inside Files in scope. The new static-plan check is red before task 2 and green after.
- Cannot run in a cloud session: a real Blueprint sync in Render (Leo re-runs it by hand after the merge and reports whether it passes).

## Merge plan

- Branch: `claude/fs-04-bp3`. Merge method: merge commit. One PR (title starts `FS-04-BP3`, body `Refs #152`).
- Conditions: the owner's `APPROVED`; an Opus Lead verdict on the exact head with `Request check: 5 of 5 items done`; green checks on that head; the owner proxy audit `PASS`; Leo taps Merge himself (D084). Never merged by the loop.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: render.yaml, tools/render-blueprint.test.mjs, docs/STAGING.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-04-bp3.md

## Readiness

| Item | Status | Evidence | Who |
| --- | --- | --- | --- |
| Repository, loop labels, skill, CI workflows, merge commits | READY | readiness check | Lead |
| Rulesets | UNVERIFIED | a private repo on a free plan cannot read them; `loop_gh.py merge` is the gate | Leo |
| Database, migrations, connectors, secrets | NOT REQUIRED | file and docs only | none |
| Browser tests, external APIs and costs | NOT REQUIRED | none | none |
| Further Render errors after this fix | UNVERIFIED | only the next sync shows them | Leo, from the next sync result |
| Hosting (Render) | NEEDS SETUP (after merge) | Leo re-runs the Blueprint sync by hand and reports the result | Leo |

Checklist for Leo by hand: (1) reply `APPROVED`, or `REVISE:`; (2) at the end, tap Merge yourself (Risk: high); (3) after the merge, re-run the Blueprint sync in Render and report pass or the new error text.

APPROVED by Leo on 2026-12-11

## Status

Built. Tasks 1-3 done in three commits after the plan (test red then green, `plan: free` removed from the static entry only, docs). Decision: only the key Render named was removed. Render may report a further error on the next sync; that would be a further small fix, and Leo reports the new error text. No live Render, Neon or service setting changed. Test results: see the phase 2 result on issue #152.
