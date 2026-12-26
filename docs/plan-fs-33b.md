# Plan: FS-33b personal-data gate answers and sign-off recorded

Issue #216. Task ID for commits: `FS-33b` (every commit, including this plan commit, starts with it). A docs task and its own slice, not a ROADMAP row; Leo's `APPROVED` on this plan is the slice approval. Repo identity checked: lheiiyy/tdms (start from main at d8768fc).

## Goal

Record Leo's written answers to items 1 to 9 of the personal-data gate (PLAN section 13) and his signature ("Pirmado", 2026-12-26), in `docs/PERSONAL-DATA-GATE.md` (merged as a draft in PR #215). Docs only: no code, schema, PERMISSIONS, dependency, secret or real personal data. Out of scope: any change to `docs/PERMISSIONS.md` or `docs/DATA-MODEL.md` (the field-level visibility rule and any erasure path are later slices that need Leo's OK); inventing any name, region, retention number or legal conclusion (blanks stay blank).

Request items (N = 14, for the D083 `Plan check`):

1. Item 1, inventory: Position (employee position and assignment history) added as its own line.
2. Item 2, visibility: HR number, mobile number and birth date visible to higher roles only; assumption "higher roles" = S, M, Sr, A (Officers do not see the three fields) flagged in one line; recorded as a field-level rule PERMISSIONS does not have yet (later slice, possible new permission id, Risk: high, needs Leo's OK then); PERMISSIONS and code untouched.
3. Item 3, hosting account: stays on Leo's personal Gmail; recorded as Leo's decision and as a deviation from D082 (3); one-line risk; "revisit before FS-40 / before real data"; D082 (3) is not claimed met.
4. Item 4, retention: records never deleted, a person is deactivated and left out of active lists; matches DATA-MODEL section 13 (conflict closed, no DATA-MODEL change); anonymise and purge proposal kept only as "not adopted"; open gap (no erasure path, no retention periods, ask the company DPO); CD-25 purge stays deferred.
5. Item 5, backups: the System Admin (Leo) runs restores; production backup location, region and encryption stay open before FS-40.
6. Item 6, no real data in dev or staging: Leo confirms none today.
7. Item 7, breach response: Leo's proposal accepted (contain, decider, notify HR and DPO, company notifies NPC and people, 72-hour rule of NPC Circular 16-03 "to be confirmed by the company DPO or legal; not legal advice"); decider and contact names left blank.
8. Item 8, DPO and registration: company holds the DPO duty (NPC Circular 2022-04 thresholds); Leo asks HR; a name only if Leo chooses; DPO reviews the gate before real data; blanks, no invented names.
9. Item 9, G-08 and G-09: "Confirmed", both still true on 2026-12-26.
10. Gate status line written exactly as in the request ("SIGNED by Leo 2026-12-26 - gate open for FS-34 to FS-39 on SYNTHETIC DATA ONLY. Real personal data is still refused until FS-40 and the follow-ups below are closed."), each answered section's Sign-off set to "Leo: signed 2026-12-26 (words: Pirmado)", and a "Follow-ups before real data" list (items 2, 3, 5, 4, 7, 8 and host encryption and region); unanswered "Leo must confirm" bullets stay visible; no history deleted.
11. `docs/DECISIONS.md`: D097 "FS-33 personal-data gate signed by Leo (2026-12-26)".
12. `docs/PLAN.md`: section 6 row FS-33 and section 15 item 6 say signed 2026-12-26 with follow-ups; FS-34 to FS-39 unblocked for synthetic data.
13. `docs/PROJECT-STATE.md`: FS-33 done (signed), Next slices = FS-34 (plan phase next), follow-ups listed; slice status row, paragraph, "Recently merged" and "Next slices" kept in step.
14. `docs/CHANGELOG.md`: one entry for FS-33b.

Status document Code updates: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` section 15.

## Tasks

1. `docs/PERSONAL-DATA-GATE.md` (items 1 to 10): add "Leo's answer (2026-12-26)" and the signed sign-off to sections 1 to 9, the exact status line at the top and the follow-ups list at the end. Check: each of the nine answers matches the request wording; `grep` finds `Pirmado`, `SYNTHETIC DATA ONLY`, `not adopted`, `D082`; no name, region or number that Leo did not give.
2. `docs/DECISIONS.md` (item 11): add D097 with the answers, the personal-Gmail deviation from D082 (3), the field-visibility assumption and the real-data refusal until FS-40 and the follow-ups. Check: D097 follows D096; numbering consistent.
3. `docs/PLAN.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` (items 12 to 14): status updates as listed. Check: the FS-33 wording and the follow-ups agree across the files; links resolve.

Model plan: build sonnet (docs only); review opus (authority documents, Risk: high); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:deps`, `npm run lint:layers` exit 0 (or unchanged from main).
- `git diff --name-only origin/main...HEAD` lists only the six files in scope; no file mode 100755 added; every commit starts with `FS-33b`.
- CI (`test` and `e2e`) green on the exact head. Nothing here is blocked in a cloud session.

## Merge plan

- Branch: `claude/fs-33b`. Merge method: merge commit, never squash; delete the branch after. One PR. Risk: high, so it is not merged by the builder: Lead verdict APPROVED on the exact head with `Request check: 14 of 14`, then the owner proxy audit (`PASS`), then the Proxy merges under Leo's Rules v2 option B as the request states. Code's phase 2 result carries `Plan check: 14 of 14`.
- Commit format: `FS-33b: <what changed>`, one commit per task 1 to 3.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: docs/PERSONAL-DATA-GATE.md, docs/DECISIONS.md, docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-33b.md

Readiness: repository, labels, CI workflows (3) and merge commits READY; no connector, secret, hosting, database or external API is needed; nothing is blocked. Owner checklist: confirm the "higher roles" assumption (S, M, Sr, A) in one word; supply the decider and DPO names yourself, only if you choose.

APPROVED by lheiiyy on 2026-12-26

## Status

Built in three commits (gate file, D097, status documents). Docs only; the checks run are `npm run lint`, `typecheck`, `check:deps`, `lint:layers` and `npm test`, all passing.
