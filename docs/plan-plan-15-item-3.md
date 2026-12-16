# Plan: plan-15-item-3

Issue #167. Task ID for commits: `PLAN-15-ITEM-3` (every commit, the plan commit included, starts with it). A docs-only slice, not a ROADMAP row. Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Request items, N = 5 for the D083 `Plan check`: (1) `docs/PLAN.md` section 15 item 3 struck through; (2) `docs/PLAN.md` section 6 item 1 note; (3) one entry each in `docs/CHANGELOG.md` and `docs/PROJECT-STATE.md`, Slice status table unchanged; (4) other docs checked for the same open question and any match listed; (5) no code, no other section 15 item, no section 6 items 2 or 3 change. Branch starts from updated `main` (FS-17 is merged, PRs 165 and 166, so nothing blocks this slice). Issue 168 (FS-17-FOLLOWUP) waits until this slice is merged.

## Goal

Close PLAN section 15 item 3 ("Confirm the TDMS sheets hold test data only"). Leo confirmed on 2026-12-14 that TDMS is built full stack, so nothing moves from the old TDMS Google Sheets (dev, test, live). Docs only.

## Tasks

Model plan: build sonnet; review opus (hard stop: Risk: high, authority document docs/PLAN.md); fix sonnet, opus on a second attempt

1. PLAN section 15 item 3 (Code). `docs/PLAN.md`: strike item 3 through in the same form as items 1 and 2 (`~~...~~`), followed by "Closed by Leo 2026-12-14: TDMS is built full stack, nothing moves from the TDMS sheets." No other item changes. Check: `git diff` touches only that line; `node tools/roadmap-page/build.mjs` runs and the item is gone from Needs Leo.
2. PLAN section 6 item 1 (Code). `docs/PLAN.md`: replace "(test data only; Leo to confirm)" with a short note that Leo confirmed on 2026-12-14 that nothing moves. The rest of the sentence (database rebuilt from DATA-MODEL, seeds from `config/`) stays. Items 2 and 3 of section 6 are unchanged. Check: `git diff` touches only that line.
3. Status (Code). `docs/CHANGELOG.md`: one entry. `docs/PROJECT-STATE.md`: one entry in the same style as TDMS-PLAN-OPEN-ITEMS; the `## Slice status` table is unchanged. This plan file gets its Status section. Check: each names `PLAN-15-ITEM-3`.
4. Same open question elsewhere (Code, plan names the result). Searched in this plan phase: no match in `docs/MIGRATION-PLAN.md`, `docs/DECISION-GATE.md` or `docs/ISSUE-REGISTER.md`. One match: `docs/adr/0001-drop-apps-script.md` line 16 ("The TDMS sheets hold test data only and live is an empty shell"). It is an accepted ADR written as history of the 2026-11-06 decision, not an open question, so it is listed here and not changed. Code repeats the search (`grep -rn "test data only\|TDMS sheets\|Leo to confirm" docs`) and lists any further match in the PR; a further file is changed only after Leo's OK (scope change).
5. Verify (Code). Run the acceptance list in Tests; the phase 2 result carries `Plan check: 5 of 5 request items covered`.

Commits (all start with `PLAN-15-ITEM-3`): the plan, then one each for tasks 1 to 3.

## Tests

- Tooling: existing `npm ci`, `npm test` (must exit 0), `npm run lint`, `npm run check:deps`, and `node tools/roadmap-page/build.mjs` (must run, with item 3 gone from Needs Leo). No database, browser or deploy.
- "Tests pass": all exit 0; CI green on the exact head; no file mode 100755; `git diff origin/main` stays inside Files in scope; no file under `apps/`, `packages/`, `db/`, `tools/` or `.github/` changes; no dependency changes.
- Cannot run in a cloud session: nothing.

## Merge plan

- Branch: `claude/plan-15-item-3`. Merge method: merge commit. One PR (title starts `PLAN-15-ITEM-3`, body `Refs #167`).
- Conditions: the owner's `APPROVED`; an Opus Lead verdict on the exact head with `Request check: 5 of 5 items done`; green checks on that head; the owner proxy audit `PASS`; Leo taps Merge himself (D084). Never merged by the loop.
- Commits: `PLAN-15-ITEM-3 T1: ...`
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-plan-15-item-3.md, tools/roadmap-page/core.test.mjs

## Readiness

| Item | Status | Evidence | Who |
| --- | --- | --- | --- |
| Repository, loop labels, skill, CI workflows, merge commits | READY | readiness check | Lead |
| Rulesets | UNVERIFIED | a private repo on a free plan cannot read them; `loop_gh.py merge` is the gate | Leo |
| Database, migrations, connectors, secrets | NOT REQUIRED | docs only | none |
| Browser tests, external APIs, costs | NOT REQUIRED | none | none |

Checklist for Leo by hand: (1) reply `APPROVED`, or `REVISE:`; (2) at the end, tap Merge yourself (Risk: high).

APPROVED by Leo (delegate) on 2026-12-16

## Status

Built. PLAN §15 item 3 and §6 item 1 updated, CHANGELOG and PROJECT-STATE entries added. Tests: see PR.

Deviation (approved by Leo's delegate on 2026-12-16): `tools/roadmap-page/core.test.mjs` line 70 threshold changed from `>= 5` to `>= 4`, because PLAN §15 now has 4 open items. Test threshold only.
