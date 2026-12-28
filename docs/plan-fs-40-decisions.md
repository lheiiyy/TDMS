# Plan: FS-40-DECISIONS

Task ID: FS-40-DECISIONS (a docs task, its own slice, not a ROADMAP row). Issue #245. Status document updated by Code: `docs/PROJECT-STATE.md`.

## Goal

Record Leo's five FS-40 answers of 2026-12-28 (given in chat) as decisions in `docs/DECISIONS.md`, and keep the status documents honest. Docs only: no code, config, secret, account, bucket, key, paid-service purchase, deploy, tag, real personal data, migration or PERMISSIONS change; the B1 lift itself is not done. Nothing is live and nothing real is verified. Five request items: (1) production hosting; (2) two-step verification on every host account; (3) CD-01 Option A; (4) B2 R2 as production file store; (5) B1 lift timing.

## Tasks

Model plan: build sonnet; review opus (Risk: high, authority document DECISIONS.md); fix sonnet, opus on a second attempt

Start from updated `main`. Read CLAUDE.md, docs/PROJECT-STATE.md, docs/DECISIONS.md, docs/FS-40-CHECKLIST.md, docs/STAGING.md and docs/HANDOFF-MODEL.md section 3A first. One commit per item; every commit starts with `FS-40-DECISIONS`.

1. `docs/DECISIONS.md`: add D098 to D102, one decision each, dated 2026-12-28, decider Leo, each with "how to undo"; no renumbering; change "New decisions continue from D097" to D102. D098: production hosting is Render (API and static site, same-origin `/api` rewrite as D092) plus Neon PostgreSQL on a paid plan, region Singapore. D099: two-step verification is on for every host account (GitHub, Render, Neon, and the file store account when it exists); it restates and extends D095. D100: CD-01 Option A, no email provider yet, `MAIL_PROVIDER` stays unset, the System Admin issues temporary passwords, the owner account stays the personal Gmail (D097 item 3). D101: Cloudflare R2 is the production file store (adapter merged in FS-40-FILESTORE, PR #244; not yet verified on a real bucket). D102: B1 (`PRODUCTION_REFUSED`) is lifted as its own slice at the very end, after the R2 staging trial and the other pre-live items and before the production deploy; it must lift both `packages/shared/src/config-rules.ts` and `R2_ENVS` in `apps/api/src/files/files.config.ts`; not done now. Check: five new rows, numbers unique, no earlier row edited.
2. `docs/FS-40-CHECKLIST.md`: settle rows B-1 (hosting pick), B-3 (file store pick), B-10 and the "CD-01 pick" section (Option A), B1 and B2 (timing and pick), citing D098 to D102; keep every verification row open and write that nothing is live. Check: the checklist still says nothing is verified on a real host.
3. `docs/PROJECT-STATE.md`: FS-40 row, "In review", "Recently merged", "Next slices" and a paragraph for this slice. `docs/CHANGELOG.md`: one entry. `docs/PLAN.md` section 15: only the items that mention hosting, CD-01, the file store or B1. Check: no status claims more than the decisions say.
4. Add this plan file.

## Tests

Docs only. `npm ci`, `npm run lint`, `npm run typecheck` and `npm test` exit 0 on the exact head. CI `test` and `e2e` green. No file mode 100755 added; a search of the diff finds no secret, key, bucket name, account ID or real value. No new tests, because no code changes.

## Merge plan

Branch `claude/fs-40-decisions`, one PR. Merge method: merge commit (not squash). Conditions: an approved Lead verdict on the exact head (Opus review), the owner proxy audit `PASS`, green CI. Risk: high, so the merge follows Rules v2 (Leo's option B) after the Lead's APPROVED on the exact head and green CI.

Risk: high
CI required: yes
Files in scope: docs/DECISIONS.md, docs/FS-40-CHECKLIST.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/plan-fs-40-decisions.md
Release policy: no deploy.
Commits: every commit starts with `FS-40-DECISIONS`.

## Readiness

READY: repository access, labels, skill, CI workflows (3), merge commits allowed. NOT REQUIRED: branch protection (free plan; `loop_gh.py merge` is the gate), hosting (deploy off). No connector, secret or account is needed. Owner checklist: reply `APPROVED`; later the proxy audit and the merge.

APPROVED by lheiiyy on 2026-12-28

## Status

Built: D098 to D102, checklist rows, status documents. Tests: see PR.
