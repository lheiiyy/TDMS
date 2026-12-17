# Plan: TDMS-DOCS-SYNC

Issue #175. A docs and rules task, its own slice (not a ROADMAP row). No code, schema, permission or dependency change. Status document Code updates: `docs/PROJECT-STATE.md` (and `docs/CHANGELOG.md`).

## Goal

The Slice status table in `docs/PROJECT-STATE.md` shows FS-17, FS-18, FS-28 and FS-29 as "In progress" and FS-15 as "FS-15-FIX in review", although all are merged. The roadmap page and the status dashboard read this table, so Leo sees a wrong status. This slice (1) makes every status document match `main`, and (2) adds a rule so each slice keeps them in step in its own PR.

Request items (5): (1) fix the Slice status table; (2) check the other status documents for drift and list them; (3) CLAUDE.md rule in Definition of done and End of slice; (4) the same check in the Lead's review (`lead.md`); (5) CHANGELOG entry and this plan.

Status and monitoring documents (item 2; a document counts if a person or a tool reads it to learn what is done or open):

| Document | Why it counts |
| --- | --- |
| `docs/PROJECT-STATE.md`: Slice status table | Read by `tools/roadmap-page` and `tools/status-dashboard`; fails on unknown words. |
| `docs/PROJECT-STATE.md`: top paragraphs ("Recently merged", "Next slices", "Open follow-ups") | Leo's and the loop's first read (CLAUDE.md read order). |
| `docs/PLAN.md` §15 (open items) | Also read by the roadmap page and the dashboard. |
| `docs/CHANGELOG.md` | One entry per merged slice; history of record. |

Known drift to fix, checked against the merged PR list on `main` (the builder re-checks each with `gh api repos/lheiiyy/tdms/pulls/<n>` before editing; nothing is guessed):

- Table rows FS-15, FS-17, FS-18, FS-28, FS-29 (below); FS-04 gets its later merged fixes.
- "Open follow-ups" lines that still say "in review, Leo taps Merge" for items that merged: FS-04-SSL (#141), FS-04-BP (#145), FS-04-BOOT (#147), FS-04-BP2 (#151), FS-04-BP3 (#153), FS-15-E2E (#124), FS-15-E2E-FIX (#127), FS-29 PR 2 (#162). Each is reworded to "merged, PR #n". Open items that are still open (cold-start test, iPhone test, G-08 record) stay.
- "Recently merged" and "Next slices" at the top are rewritten to the latest merged slices (FS-17, FS-18, FS-28, FS-29 and the loop and docs tasks) and the real next slice.
- `docs/PLAN.md` §15: item 4 (CD-01) is checked against D093; items 5 to 7 are checked against DECISION-GATE and kept if still open. Only a proven stale item is changed.
- `docs/CHANGELOG.md`: one entry per merged slice is checked from FS-14 onward; a missing entry is added (the tail already covers FS-17, FS-18, FS-28, FS-29, FS-17-FOLLOWUP, AUTH-HARDENING and LOOP-GRAPHIFY-ADVISORY; the builder lists any gap in the PR).

Corrected Slice status rows (for Leo to check before the build):

| ID | Status | Note |
| --- | --- | --- |
| FS-04 | Done | PRs #88, #89, #90, #98; staging on Render (D090); later fixes #141 (SSL), #145, #151, #153 (Blueprint), #147 (BOOT) |
| FS-15 | Done | PR #94; FS-15-E2E #124 (CI e2e, Chromium and WebKit); FS-15-FIX #125 (theme); #127, #129, #131, #139 |
| FS-17 | Done | PRs #165 (reset flow, fake mail), #166 (SMTP adapter); follow-ups #170, #172 |
| FS-18 | Done | PR #157 (issue #156) |
| FS-28 | Done | PR #159 (issue #158) |
| FS-29 | Done | PRs #161 (PR 1), #162 (PR 2, locations and WF-011 skeleton) |

All other rows already match `main` and stay. Docs and loop slices (LOOP-*, AUTH-HARDENING, PLAN-15-ITEM-3) are not in the table (it lists FS ids only); they stay in CHANGELOG.

## Tasks

Six tasks or fewer. Agent: Code. One commit each, each message starting `TDMS-DOCS-SYNC`.

1. Fix the Slice status table in `docs/PROJECT-STATE.md` to the rows above, after checking each merged PR. Check: `npm run test:roadmap` and the status dashboard test pass; the table parses (no unknown word, no duplicate).
2. Fix the other drift listed above in `docs/PROJECT-STATE.md` (top paragraphs, follow-ups), `docs/PLAN.md` §15 and `docs/CHANGELOG.md`. Check: each changed line cites a merged PR number that exists.
3. CLAUDE.md: in Definition of done and in End of slice, add the rule that every slice updates, in the same PR as its change, its row in the Slice status table, its PROJECT-STATE paragraph, `docs/CHANGELOG.md`, `docs/PLAN.md` §15 when it closes or opens an open item, and any other status document in the list above; a slice split into several PRs updates its row in each PR (for example "PR 1 of 2 merged"). Check: `npm run lint` (prettier) exit 0.
4. `.claude/skills/github-loop/references/lead.md`, Review checklist: the verdict lists each status document above and whether the PR updated it; a missing update is a `[MAJOR]` finding that makes the verdict CHANGES REQUESTED, except when the PR changes no status (a pure test fix). The `Request check` line is unchanged. Check: `npm run test:loop` passes (the skill text is not parsed by a script, so no script change).
5. `docs/CHANGELOG.md` entry for TDMS-DOCS-SYNC, and the plan Status section. Check: `npm test`, `npm run lint` and `npm run check:deps` exit 0; no file mode 100755; `git diff --name-only origin/main...HEAD` lists only files in scope.

Model plan: build opus; review opus (hard stop: CLAUDE.md and the loop's own skill, Risk: high); fix opus, opus on a second attempt.

## Tests

- `npm test` and `npm run lint` exit 0; `npm run test:roadmap` and the status dashboard test pass on the corrected table.
- `core.test.mjs` change only if a count in it comes from the real table (the fixtures are separate files, so none is expected).
- No file mode 100755 added (`git diff --summary origin/main...HEAD`).
- CI on the exact head is green (`test`, `e2e`; Graphify is advisory).
- Cannot run in a cloud session: nothing; no database or browser test is needed.

## Merge plan

Branch `claude/tdms-docs-sync`, one PR. Merge method: merge commit. Opus review, the owner proxy audit (`PASS`), green required checks, then Leo taps Merge himself (D084).

Risk: high
CI required: yes
Files in scope: CLAUDE.md, docs/PROJECT-STATE.md, docs/PLAN.md, docs/CHANGELOG.md, .claude/skills/github-loop/references/lead.md, docs/plan-tdms-docs-sync.md, tools/roadmap-page/core.test.mjs
Release policy: no deploy

Commits: `TDMS-DOCS-SYNC: <what>`

## Readiness

Repository access, labels and CI are READY (readiness.py, run below). Rulesets UNVERIFIED (free plan). No secrets, hosting or database needed. Owner checklist: check the corrected rows above; reply `APPROVED`; tap Merge yourself after the audit.

APPROVED by Leo's delegate on 2026-12-17

## Status

Built on 2026-12-17, PR #176, awaiting review. Every PR in the corrected rows was checked with `gh api repos/lheiiyy/tdms/pulls/<n>` and is merged. `docs/PLAN.md` §15 was checked: item 4 already carries the D093 status, items 5 to 7 are still open, so it is unchanged. `docs/CHANGELOG.md` has an entry for every merged slice from FS-14 onward, so only the TDMS-DOCS-SYNC entry was added. Older history paragraphs in PROJECT-STATE that say "in review" are kept as written. Tests: `npm test`, `npm run lint`, `npm run test:roadmap`, `npm run test:status`; see the PR result.
