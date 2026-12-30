# Plan: FS-40-XSSTEST

Task ID: FS-40-XSSTEST (a test-only slice, not a ROADMAP row). Issue #255. Closes PLAN section 15 item 25(f) and the checklist row XS-1. Status documents updated by Code: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` section 15, `docs/FS-40-CHECKLIST.md`.

## Goal

Prove with tests that hostile strings (`<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, a very long string, a string with quotes and angle brackets) show as plain text and never as markup in the web app, and report, without silently fixing, any place where they do not. Surfaces: People list and detail (person and employee names), Users admin, store and brand names (master data), TDD and HR import review cells and error rows, Settings and Backups error text, the toast or error banner, and the page title. A static check also confirms that `dangerouslySetInnerHTML`, `innerHTML` and `eval(` do not exist in `apps/web/src` outside tests (the grep result goes in the PR). Out of scope: B1, secrets, accounts, real personal data, deploy, schema, permission matrix, new dependency, API changes. A fix is made only if a test finds real unsafe rendering, and then only the smallest change in that component; it becomes a stop (own OK from Leo) if it needs a new dependency, a new PERM or RULE id or an API contract change.

## Tasks

Model plan: build sonnet; review sonnet (tests only, Risk: normal); fix sonnet, opus on a second attempt

Start from updated `main`. Read CLAUDE.md, docs/PROJECT-STATE.md, PLAN section 15 item 25(f), FS-40-CHECKLIST section D4, then the web code named below. One commit per task; every commit starts with `FS-40-XSSTEST`.

1. Shared fixture and static grep test: add `apps/web/src/hostile.ts` (test helper, hostile string list) and `apps/web/src/noRawHtml.test.ts` (reads `apps/web/src` and fails on `dangerouslySetInnerHTML`, `innerHTML` or `eval(` in non-test files). Check: test passes; the grep result is quoted in the PR.
2. People: tests in `apps/web/src/people/` render the person list, the employee list, the person view, the employee profile and the merge dialog with hostile names and assert the text is in the DOM, and that no `script` or `img` element appears. Check: tests pass.
3. Admin and master data: tests in `apps/web/src/admin/` and `apps/web/src/masterdata/` for Users admin rows, Settings and Backups error text, and store and brand names. Check: tests pass.
4. Imports and errors: tests in `apps/web/src/imports/` for review row cells, error rows and reconciliation text (TDD and HR kinds), and in `apps/web/src/auth/` and the shell for the error banner, toast and page title (the title is checked as text in `document.title`). Check: tests pass.
5. Report and fix: if any test finds unsafe rendering, record it in the PR and fix only the smallest part. If none, say so. Optional only if cheap: one Playwright check on the staging-like data. Check: all new tests pass.
6. Docs in the same PR: PROJECT-STATE (slice row, paragraph, "Recently merged", "Next slices"), CHANGELOG, PLAN section 15 item 25(f) marked closed (or the findings listed), FS-40-CHECKLIST row XS-1, and this plan file.

## Tests

`npm ci`, `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` exit 0 on the exact head. `npm run test:db` is not touched. CI `test` and `e2e` are green on the head. "Tests pass" means exit 0 for each command. No file mode 100755 is added, and no secret is in any file.

## Merge plan

Branch `claude/fs-40-xsstest`, one PR. Merge method: merge commit (not squash). Conditions: an approved Lead verdict on the exact head with `Request check: N of N`, green CI. Commits: every commit starts with `FS-40-XSSTEST`.

Risk: normal
CI required: yes
Files in scope: apps/web/src/, docs/plan-fs-40-xsstest.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/FS-40-CHECKLIST.md
Release policy: no deploy

## Readiness

READY: repository access, labels, skill, CI workflows (3), merge commits allowed. NOT REQUIRED: branch protection (loop merge is the gate), hosting (deploy off). No setup is needed from Leo. If a test finds an unsafe place in auth or permission code, Lead raises the risk to high.

APPROVED by lheiiyy on 2026-12-30

## Status

Built in 3 commits. Tests: `npm run lint`, `npm run typecheck`, `npm run build` and `npm test` exit 0 (web: 31 files, 589 tests). Grep of `dangerouslySetInnerHTML`, `innerHTML` and `eval(` in non-test `apps/web/src`: no match. No unsafe rendering found; no component changed. No Playwright case added (optional item, not cheap).
