# Plan: tdms-cd01-decision

Issue #154. Task ID for commits: `TDMS-CD01-DECISION` (every commit, the plan commit included, starts with it). A docs-only slice, not a ROADMAP row. Repo identity checked: lheiiyy/tdms. Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`. Request items, N = 5 for the D083 `Plan check`: (1) new decision row in `docs/DECISIONS.md`; (2) `docs/CONFIGURATION.md` CD-01 row and CFG-007 line; (3) `docs/PLAN.md` section 15 item 4 and FS-17 row, plus the same wording in `docs/ROADMAP.md` 4-005 and `docs/DECISION-GATE.md` where they list CD-01; (4) `docs/PROJECT-STATE.md` FS-17 row and FS-04 completion, `docs/CHANGELOG.md` entry, this plan file; (5) no code, dependency or live change, no mail sent.

## Goal

Record Leo's decision on CD-01 (2026-12-12): the interim answer of D069 stays, so FS-17 is no longer blocked by CD-01 for the build. Docs only.

## Tasks

Model plan: build sonnet; review opus (hard stop: Risk: high, authority documents); fix sonnet, opus on a second attempt

1. Decision (Code). `docs/DECISIONS.md`: add D093 (decider Leo, date 2026-12-12): CD-01 stays on the D069 interim sender (the personal Gmail already recorded there) until the personal-data gate FS-33; before go-live Leo chooses the final sender and provider (candidate discussed: a transactional email provider by API with a role address on figaro.ph, which needs SPF and DKIM records added by company IT; not chosen here); reason: the Apps Script rule that the sender equals the script owner no longer applies on NestJS, and no real employee data or real send exists before FS-33. Update the "continue from D093" line to D094. D069 is not edited, except a pointer only if the file's own convention requires it. Check: D093 present once, numbering line updated.
2. Configuration (Code). `docs/CONFIGURATION.md`: the CD-01 row and the CFG-007 line show: interim answer confirmed until FS-33; final sender and provider chosen before go-live; the owner-equality check (CFG-007, SY-003) is archived Apps Script history and does not bind the new stack. No other setting changes. Check: `git diff` touches only those two lines.
3. Plan, roadmap, gate (Code). `docs/PLAN.md` section 15 item 4 and the FS-17 row: FS-17 is not blocked by CD-01 for the build; it delivers the Mail port, a fake provider for tests, the reset flow with `email_log`, and an SMTP adapter selected by environment settings; no real send without Leo's explicit word; whether the SMTP adapter needs a new dependency is decided in the FS-17 plan (a new dependency is a scope change and needs Leo's OK; none is added here). `docs/ROADMAP.md` (4-005 rows) and `docs/DECISION-GATE.md`: same status wording only where CD-01 is listed. Check: each file names D093.
4. Status (Code). `docs/PROJECT-STATE.md`: FS-17 row Blocked -> Next with a one-line reason; the agreed-order line keeps FS-18 before FS-17; record FS-04 (SSL, Blueprint, BOOT, BP2, BP3) complete and the Render Blueprint sync passing (Leo's Manual sync, 2026-12-12, both services Deployed, health check and web page verified by Leo). `docs/CHANGELOG.md`: one entry. This plan file gets its Status section. Check: each names TDMS-CD01-DECISION.
5. Verify (Code). Run the acceptance list in Tests; the phase 2 result carries `Plan check: 5 of 5 request items covered`.

Commits (all start with `TDMS-CD01-DECISION`): the plan, then one each for tasks 1 to 4.

## Tests

- Tooling: existing `npm ci`, `npm test`, `npm run lint`, `npm run check:deps`. No database, browser or deploy.
- "Tests pass": all four exit 0; CI green on the exact head; no file mode 100755; `git diff origin/main` stays inside Files in scope; no file under `apps/`, `packages/`, `db/`, `tools/` or `.github/` changes; no dependency changes.
- Cannot run in a cloud session: nothing; no live check is needed.

## Merge plan

- Branch: `claude/tdms-cd01-decision`. Merge method: merge commit. One PR (title starts `TDMS-CD01-DECISION`, body `Refs #154`).
- Conditions: the owner's `APPROVED`; an Opus Lead verdict on the exact head with `Request check: 5 of 5 items done`; green checks on that head; the owner proxy audit `PASS`; Leo taps Merge himself (D084). Never merged by the loop.
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: docs/DECISIONS.md, docs/CONFIGURATION.md, docs/PLAN.md, docs/ROADMAP.md, docs/DECISION-GATE.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-tdms-cd01-decision.md

## Readiness

| Item | Status | Evidence | Who |
| --- | --- | --- | --- |
| Repository, loop labels, skill, CI workflows, merge commits | READY | readiness check | Lead |
| Rulesets | UNVERIFIED | a private repo on a free plan cannot read them; `loop_gh.py merge` is the gate | Leo |
| Database, migrations, connectors, secrets | NOT REQUIRED | docs only | none |
| Browser tests, external APIs, costs | NOT REQUIRED | none; no mail is sent | none |
| Final sender and provider, DNS (SPF, DKIM on figaro.ph) | NEEDS SETUP (before go-live, not this slice) | not chosen here | Leo, company IT |

Checklist for Leo by hand: (1) reply `APPROVED`, or `REVISE:`; (2) at the end, tap Merge yourself (Risk: high). Note: the issue dates the decision 2026-12-12 and the plan uses that date as written.

APPROVED by Leo on 2026-12-11

## Status

Built 2026-12-11 (Code). D093 added; CONFIGURATION, PLAN, ROADMAP, DECISION-GATE (G-01, the only place it touches the sender; CD-01 is not named there), PROJECT-STATE and CHANGELOG updated. Decision: D069 not edited. Tests: see the PR.
