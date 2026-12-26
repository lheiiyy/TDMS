# Plan: FS-33 personal-data gate, draft answers (unsigned)

Task ID: FS-33 (PLAN §6 row FS-33, §13 checklist). Issue #214. Status documents updated by Code: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.

## Goal

Record written DRAFT answers to PLAN §13 items 1 to 8 in a new file `docs/PERSONAL-DATA-GATE.md`, and restate item 9 (G-08 and G-09, D095) marked "re-confirm at sign-off". Each item has "Draft answer" (only facts from repo docs, with the doc and section named), "Leo must confirm" (open facts only Leo, HR or company IT can give) and "Sign-off" (Leo: pending, date: pending). The file starts with the status line "DRAFT - NOT SIGNED - gate closed" and says it is not legal advice. The gate is NOT passed by this slice; FS-34 to FS-39 stay blocked until Leo signs in a later, separate step. Out of scope: code, schema, new PERM ids, dependencies, secrets, accounts, paid services, real personal data, any file other than those listed in the scope below. Anything unknown (region, vendor setting, person's name, retention number) is marked "Leo must confirm" or "proposal", never stated as fact.

## Tasks

Model plan: build sonnet; review opus (Risk: high, authority documents); fix sonnet, opus on a second attempt

Start from updated `main` (59cc472). Read CLAUDE.md, docs/PROJECT-STATE.md, docs/PLAN.md (§6 row FS-33, §13, §15 item 6), docs/PERMISSIONS.md, docs/DATA-MODEL.md, docs/STAGING.md, docs/DECISION-GATE.md, docs/DECISIONS.md, docs/ARCHITECTURE.md first. One commit per item; every commit starts with `FS-33`.

1. Add `docs/PERSONAL-DATA-GATE.md`: status line, not-legal-advice note, sections for items 1 to 8 (inventory from DATA-MODEL and FS-34 to FS-39 scope; field visibility by role from PERMISSIONS; hosting, encryption, host account holder and ownership transfer for Render, Neon and Cloudflare from STAGING and ARCHITECTURE; retention and meaning of "delete" with append-only history as a proposal; backups from FS-26 with the production backup target stated as unverified; no real data in dev or staging; breach response as a proposal with blanks for names; DPO or registration stated as open), and item 9 restating the D095 answers. Check: every claim names a repo doc or is marked "Leo must confirm" or "proposal"; no sentence says the gate is passed or signed.
2. Add decision D096 to `docs/DECISIONS.md`: "FS-33 draft answers recorded, gate stays closed until Leo signs (2026-12-26)". Check: numbering continues after D095.
3. Update `docs/PLAN.md` §6 row FS-33 and §15 item 6 to point to `docs/PERSONAL-DATA-GATE.md` and say "draft, awaiting Leo sign-off". Check: the gate is not described as passed.
4. Update `docs/PROJECT-STATE.md` (Next slices: FS-33 awaits Leo's sign-off, FS-34 to FS-39 blocked; the FS-33 row and paragraph; Recently merged when this lands), add a `docs/CHANGELOG.md` entry, and add this plan file. Check: all status documents agree with each other.

## Tests

Docs only. `npm ci`, `npm run lint`, typecheck, `npm test`, `npm run check:deps` and `npm run lint:layers` exit 0 or are unchanged from main. No file mode 100755 added. `git diff --stat origin/main` shows docs files only. `npm run test:e2e` and `npm run test:db` run in CI; CI `test` and `e2e` must be green on the exact head. A manual read checks that every link and decision number is consistent.

## Merge plan

Branch `claude/fs-33-personal-data-gate-draft`, one PR. Merge method: merge commit (not squash). Conditions: an approved Lead verdict on the exact head (`Request check` N of N), the owner proxy audit `PASS`, green CI. The merge records a DRAFT only; Leo's sign-off is a separate later step and stays Leo only.

Risk: high
CI required: yes
Files in scope: docs/PERSONAL-DATA-GATE.md, docs/DECISIONS.md, docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-33.md
Release policy: no deploy.
Commits: every commit starts with `FS-33`.

## Readiness

READY: repository access (public repository, so no personal data or real names in the file), labels, skill, CI workflows (3), merge commits allowed. NOT REQUIRED: branch protection (`loop_gh.py merge` is the gate), hosting (deploy off). Owner checklist: review the draft, answer each "Leo must confirm" item and sign in a later step.

APPROVED by Leo (lheiiyy) on 2026-12-26

## Status

Built. T1 `docs/PERSONAL-DATA-GATE.md`, T2 D096, T3 PLAN §6 and §15, T4 PROJECT-STATE, CHANGELOG. The gate is not passed. Tests: see the PR.
