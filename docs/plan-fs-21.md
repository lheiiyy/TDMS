# Plan: fs-21

Task ID for commits: `FS-21` (every commit, the plan commit included). Issue #211. Repo confirmed: lheiiyy/tdms, started from updated `main` (8f31f30, FS-20b, PR #210). Phase 1 is this plan only; no code is changed.

## Goal

Users administration for System Admin (PLAN §6 FS-21, WF-012): create a user, change a role, deactivate and reactivate. Development and staging only; synthetic users only (G-08 and G-09 answered, D095, re-confirmed at FS-33).

Request items (7):

1. **Create.** Admin creates a user. The temporary password is generated on the server, returned once in the create response, never logged, never stored in clear text (argon2id hash only, existing `PasswordHasher`), and `must_change_password` is true so the user must change it at first sign-in under the existing FX-002 rules (not weakened).
2. **Role change.** Role change by Admin; a user cannot change their own role (PERMISSIONS PERM-110); every change is audited with who, what, when and why (reason required).
3. **Last-Admin guard.** The last active System Admin cannot be demoted or deactivated (error `BLOCKED_BY_RULE`, same pattern as RULE-010).
4. **Deactivate and reactivate (WF-012).** Deactivation (reason required, not self) ends all of the user's sessions in the same transaction (`sessions.ended_reason = 'deactivated'`), keeps history, and writes `USER.DEACTIVATED` and `SESSION.ENDED_BY_ADMIN`. Reactivation (same reason and audit rules) writes `USER.REACTIVATED`.
5. **Web.** The FS-27b Users screen stays the base; add Create, Change role, Deactivate and Reactivate actions with the existing permission-gated UI pattern, responsive at 375, 768 and 1280 px, with Playwright coverage on synthetic users only. The temporary password is shown once in a dialog and is not kept in state after it is closed.
6. **Tests**, synthetic data only: happy path per action; no self-role-change; last-Admin guard (demote and deactivate); sessions end on deactivation; temporary password shown once and absent from logs and audit rows; permission denied for non-Admin; stale `row_version` conflict.
7. **Status documents** in the same PR: slice row, PROJECT-STATE paragraph and top paragraphs, CHANGELOG, PLAN §15 (item 14(d) and a new FS-21 open-items item), and API-CONTRACT §8.2 (route lines only).

Out of scope (each stays with its own slice): the approval request before a deactivation (AMB-15, FS-36); queue items, delegation end and notification on deactivation (WF-012 side effects, FS-36, FS-24; the read-time check that a deactivated user gives no access already exists); reset of a temporary password and clear cooldown (PERM-111, `users.resetPassword`, later slice); assigned brands (`users.setBrands`); FLAG-001 (done in FS-22); any email or SMS (CD-01 is Leo's hard stop); real employee data.

### Leo decides

- **(a) Delivery of the temporary password.** Options: (1) shown once to the Admin on screen, in the create response only (pick); (2) email to the user (needs CD-01 mail provider, hard STOP); (3) Admin types the password (weaker, Admin knows it). **Pick: (1).** The Admin hands it to the user in person or by a channel Leo chooses; no email.
- **(b) PERM ids.** The matrix already covers the actions: PERM-110 (create, edit role, reactivate; API-CONTRACT 8.2) and PERM-115 (deactivate; Admin Y). **Pick: no new PERM id, no matrix seed change.** Both are Admin only, `all` scope.
- **(c) Schema.** Options: (1) none: `users` already has `status`, `role_code`, `must_change_password`, `row_version`, and `sessions.ended_reason` already allows `'deactivated'`; the reason, old and new value live in the audit row (pick); (2) add `deactivated_at` and `deactivation_reason` columns (a schema change). **Pick: (1), no migration.**
- **(d) Deactivation path.** Options: (1) Admin deactivates directly (WF-012 actor is Admin; AMB-15 only concerns who may *request*) and FS-36 adds the request and queue path (pick); (2) wait for FS-36. **Pick: (1).**
- **(e) Who may be created.** Any of the seven role codes is allowed by the API? Pick: only the five TDD roles (`officer`, `supervisor`, `manager`, `senior`, `admin`), because PERMISSIONS says Store Head and Area Manager are v2 (`roles.is_tdd_role`); other codes answer `VALIDATION`.
- **(f) New audit events** `USER.CREATED`, `USER.ROLE_CHANGED`, `USER.DEACTIVATED`, `USER.REACTIVATED`, `SESSION.ENDED_BY_ADMIN`. Pick: add `USER.ROLE_CHANGED`, `USER.DEACTIVATED` and `USER.REACTIVATED` to `SENSITIVE_ACTIONS` so a reason is enforced by the audit writer (a one-line change in `audit.writer.ts`). API-CONTRACT 8.2 names `USER.UPDATED` for `users.update`; this plan uses `USER.ROLE_CHANGED` because only the role changes in this slice, and updates that contract line.

Stop conditions (BLOCKED, not guessed): a new PERM id, any migration, a new dependency, any secret or mail provider, a global error mapping change, or real personal data. None is planned.

## Tasks

Two PRs, no stacked PRs: PR 1 API (tasks 1 to 5), PR 2 web (tasks 6 to 8) branched from updated `main` after PR 1 merges. Order, with one commit per milestone (each starts with `FS-21`; RULE and PERM ids cited):

1. **Shared rules** `packages/shared/src/user-admin-rules.ts` (pure, no I/O, no clock): body checks for create (`hr_employee_no` digits, `short_name`, `role_code` in the TDD set, `reason` optional on create), role change and deactivate or reactivate (reason 5 to 500 characters, `row_version`), `canDemoteOrDeactivate(activeAdmins, targetId)` (last-Admin), `canChangeOwnRole`. Test first (TDD). Commit `FS-21: shared user administration rules (PERM-110, PERM-115)`.
2. **Temporary password generator** in the auth module: `randomBytes`, 16 characters from an unambiguous alphabet, always passes FX-002; unit test that it passes the FX-002 check and never repeats. Commit `FS-21: temporary password generator`.
3. **API create** `POST /api/v1/admin/users` (PERM-110, `all` scope): allocates `USR-nnnn` through `IdService`, hashes with `PasswordHasher`, inserts with `must_change_password = true`, `created_by` the actor, audit `USER.CREATED` (new value has no password, no hash). Duplicate Employee ID or active short name answers `CONFLICT`/`VALIDATION` as the existing codes allow. The response carries `temporary_password` once. Repository method added in `users.repository.ts` (only repositories touch the driver). Commit `FS-21: create user with a one-time temporary password (PERM-110)`.
4. **API role change** `PUT /api/v1/admin/users/:id/role` (PERM-110): `{role_code, reason, row_version}`; self refused with `BLOCKED_BY_RULE`; last-Admin demotion refused (`RULE-010`-style id, new `RULE-` id only if the rules doc needs one: if so BLOCKED for Leo's OK); audit `USER.ROLE_CHANGED` with old and new role and reason; the user's sessions are not ended, and the next request reads the new role (existing guard). Commit `FS-21: role change with self and last-Admin guards (PERM-110)`.
5. **API deactivate and reactivate** `PUT /api/v1/admin/users/:id/status` (deactivate: PERM-115; reactivate: PERM-110): `{status, reason, row_version}`; self and last Admin refused; deactivation ends all sessions through `SessionsRepository.endAllForUser(..., 'deactivated')` in the same transaction and writes `USER.DEACTIVATED` and `SESSION.ENDED_BY_ADMIN`; reactivation clears nothing else and keeps `must_change_password` as it is; both lock the Admin set then the target in one fixed order (as `ExecomFlagService`). Docs: API-CONTRACT §8.2 lines. Commit `FS-21: deactivate and reactivate (WF-012, PERM-115)`. **PR 1 ends here** (status documents for PR 1: slice row "PR 1 of 2").
6. **Web client and dialogs** in `apps/web/src/admin/` (`client.ts` calls, a create dialog, a role dialog with reason, a deactivate or reactivate dialog with reason): actions shown only to a user whose capabilities allow them, buttons disabled for the signed-in user's own row; fixed plain-English messages from the error code; the temporary password lives only in the dialog state, has a Copy button and a "shown once" note, and is cleared on close. Commit `FS-21: Users screen write actions`.
7. **Component and e2e tests**: `screens.test.tsx` cases and `apps/web/e2e/users-admin.e2e.ts` at 375, 768 and 1280 px; committed screenshots under `docs/screens/fs-21/`. Commit `FS-21: Users administration e2e and screenshots`.
8. **Status documents** for PR 2: slice row, PROJECT-STATE paragraph and top paragraphs, CHANGELOG, PLAN §15. Commit `FS-21: status documents and changelog`.

Model plan: build sonnet; review opus (risk paths: auth, session, permission and authority documents; hard stop); fix sonnet, opus on a second attempt

## Tests

- TDD on the pure rules (`npm test` workspace `packages/shared`).
- Integration (`npm run test:db`, needs `TEST_DATABASE_URL`): create, role change, deactivate, reactivate happy paths; no self-role-change; last-Admin guard for demote and deactivate; deactivation ends every session of the user and a later request with that cookie answers `SESSION_EXPIRED` or `AUTH_REQUIRED`; the created user signs in with the temporary password and is forced to change it; the temporary password does not appear in `audit_log` rows, the error log table or captured log output (a logging spy as in `auth.logging.int.spec.ts`); a non-Admin gets `FORBIDDEN` on every route; stale `row_version` answers `CONFLICT`; each audit row has who, what, old and new value and reason; the audit row rolls back with a failed change.
- PERM test (FS-18) lists every new route with its PERM id; the new routes are not public.
- Web: component tests for the dialogs (password shown once, cleared on close) and Playwright at 1280, 768 and 375 px on synthetic users.
- Gates: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Cannot run in a cloud session: none expected; if `test:db` needs a database that is missing, CI is the evidence and the result says so.

## Merge plan

Branch `claude/fs-21` for PR 1; `claude/fs-21-web` for PR 2 from updated `main` after PR 1 merges. Merge method: merge commit (not squash). Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, then Leo's proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Code does not merge a Risk: high PR. Commits: `FS-21: ...` (matches `commit_ref_pattern`).
Release policy: no deploy

Risk: high
CI required: yes
Files in scope: packages/shared/src/, apps/api/src/admin/, apps/api/src/auth/, apps/api/src/database/audit.writer.ts, apps/api/src/app.module.ts, apps/web/src/admin/, apps/web/e2e/, docs/screens/fs-21/, docs/plan-fs-21.md, docs/API-CONTRACT.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md

## Readiness

Repo access, labels, CI, merge method, open PRs (0): READY (readiness.py). G-08 and G-09: answered (D095). Database `TEST_DATABASE_URL` for `test:db`: READY in CI (Postgres 16 service), UNVERIFIED in this cloud session. Secrets, hosting, connectors, external APIs, costs, mail provider: NOT REQUIRED (no email by design, CD-01 untouched). Owner checklist: (1) confirm the picks (a) to (f); (2) agree that FS-36 owns the approval, queue and delegation side effects; (3) after each PR, the proxy audit and the Proxy merge as Rules v2 says.

## Status

APPROVED by lheiiyy on 2026-12-25 (picks (a) to (f) as written). PR 1 of 2 (API) built: tasks 1 to 5. The round 1 claim that `npm test` passed was wrong: `apps/api/src/database/audit.writer.spec.ts` failed (1 of 362) because its `SENSITIVE_ACTIONS` list was not updated.

Review round 1 fixes (PR #212): the `SENSITIVE_ACTIONS` list assertion; reactivation answers `VALIDATION` (`DUPLICATE`) for a taken short name or e-mail; the last active EXECom holder cannot be deactivated (`RULE-010`, the FS-22 guard `canClearExecomFlag`); control characters refused in `short_name` and `reason`; `Cache-Control: no-store` on the create response; the missing tests. History (addition to pick (c), no schema change): besides the audit row, a role change writes a `record_history` row (ENT-024) and a deactivation or reactivation writes a `status_history` row (WF-012) through the existing `HistoryWriter`. Files outside the scope line, test only: `apps/api/src/database/audit.writer.spec.ts` and `apps/api/src/authz/perm-registry.spec.ts`. Local results after the fixes: `npm test` exit 0 (shared 370, api 362, web 384 pass), `npm run test:db` exit 0 (74 suites, 1117 pass), lint and typecheck exit 0.

PR 1 merged (2bd4657). PR 2 (web, tasks 6 to 8) built on `claude/fs-21-web` with the two Lead MINOR fixes of the PR 1 verdict (duplicate mapping in `insertUser` and `setStatus`; one lock helper `guarded-users.repository.ts` for `UsersRepository` and `MatrixAdminRepository`, so `apps/api/src/authz/matrix-admin.repository.ts` is touched, outside the scope line, as the CONTINUE of 2026-12-25 asked). Added test: two creates at once with one short name. Local results: `npm run test:db` exit 0 (74 suites, 1117 pass before the added test), web `vitest` and Playwright (chromium) pass; webkit is not installed in the cloud session, CI is the evidence for it.
