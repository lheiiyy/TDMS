# Plan: fs-36

Task ID for commits: `FS-36` (every commit, the plan commit included). Issue #224. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-35 merged: #222, #223). SYNTHETIC DATA ONLY (D096, D097): no real person, name or number in code, tests, fixtures or docs. Risk: high (approvals, permissions use, sessions, personal data model). Items marked **Leo decides** need Leo's OK; each has a recommended pick.

## Goal

- Problem: WF-008 (employee deactivation) and WF-012 (TDD user deactivation) do not run through an approval yet. Today an Admin can deactivate an employee (`POST /employees/:id/deactivate`, FS-35) or a user (`PUT /admin/users/:id/status`, FS-21) directly, with no second person, no queue items and no delegation end. FS-36 builds the request, the Admin decision and the side effects on top of the existing FS-19 approvals, FS-24 queue, FS-21 sessions and FS-20 delegations code. No web screens (FS-39), no import (FS-37), no store deactivation (WF-011), no new PERM id, no PERMISSIONS change, no dependency, no global error mapping change.
- Users: System Admin through the API. Development and staging only, synthetic employees and users.
- Scope (request items):
  1. **Request and withdraw (item 1).** New `apps/api/src/deactivations/` module. `POST /api/v1/deactivations` with `{subject_type: "employee" | "user", subject_id, reason}` creates an `approval_requests` row of the existing kind `EMPLOYEE_DEACTIVATION` through `ApprovalsService.create` (subject type `employees` or `users`; the kind column check and the pending-unique index already allow this; no migration). `POST /api/v1/deactivations/:approvalId/withdraw` calls `ApprovalsService.withdraw` (only the requester, only while pending). The Admin decides on the existing `POST /api/v1/approvals/:id/decision` (approve needs a reason, AR-11); no self-approval (rule 9, `mayDecide`, unchanged).
  2. **On approval (item 2).** In the approval transaction the hook sets the employee (or user) to `deactivated` (never deleted), writes `status_history`, the field history and audit (`EMPLOYEE.DEACTIVATED` or `USER.DEACTIVATED`), calls `QueueService.enqueueForDeactivation(tx, person, cause, actor)`, ends every open session of the user (`SessionsRepository.endAllForUser`, audit `SESSION.ENDED_BY_ADMIN`) and ends the user's delegations (DL-08, WF-007 row 7, audit `DELEGATION.ENDED`). Any throw rolls the decision back with it, so nothing is half done. On reject or withdraw only the approval rows change.
  3. **Hook registration (item 3).** `DeactivationApprovalHook` implements `ApprovalSubjectHook` for `EMPLOYEE_DEACTIVATION` and is registered with `ApprovalHookRegistry` (PLAN section 15 item 11): `onCreate` checks that the subject exists, is active and has no pending request; `onApproved` runs item 2; `onRejected` and `onWithdrawn` write the subject's own audit row (`EMPLOYEE.DEACTIVATION_REJECTED` or `.DEACTIVATION_WITHDRAWN`, ids only). The queue gets no production source hook here: no table of open plans, enrollments or CAPAR cases exists yet, each owning slice registers its own (item 9 stays open for those).
  4. **History and audit (item 4).** Rows in the same transaction as each write; audit holds ids and field names only (FS-34 L4 rule).
  5. **Log safety (item 5).** The FS-05 log-safety test and the redaction list gain the deactivation routes and the new body fields (`reason`, `subject_id`); no person value in any log line or error message.
  6. **Tests** on clearly fake values only (list under Tests).
  7. **Status documents** in the same PR as each change: FS-36 row, PROJECT-STATE paragraph and top paragraphs, CHANGELOG, PLAN section 15 (items 9, 11, 12(e) closed as far as built; new gaps recorded), WORKFLOWS (WF-008 and WF-012 "Built" notes), API-CONTRACT (the two new routes; a note that the direct routes remain as the Admin emergency path), PERMISSIONS note only if Leo's L1 pick needs one.
  8. **Out of scope:** web screens (FS-39), import (FS-37), WF-011, field-level visibility, a new PERM id or PERMISSIONS change, any new dependency, global error mapping change, real personal data, deploy, reactivation by approval (reactivation stays the plain Admin action).
- Success: every request item has a named passing test; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0 on the exact head; no file mode 100755 added; CI `test` and `e2e` green on the exact head; every commit starts with `FS-36`.
- Risks: the last-Admin and last-EXECom guards must still hold at approval time (the state can change between request and decision); a deactivation that leaves a signed-in session or an active delegation (tested); the direct routes staying open as the Admin emergency path (L5 B, Leo's pick: unchanged and still audited); a cross-module change (the employees, users, delegations and queue services are called through their public methods only, no cross-repository access); personal data in logs (tested); a new route without a PERM id (the FS-18 PERM test lists both).
- Effort: L. Two PRs, no stacked PRs: **PR 1** WF-008 (employee path) with the shared rules, module, hook and queue call (T1 to T3); **PR 2** WF-012 (user path, sessions, delegations, linked user), log safety and closure (T4 to T7). PR 2 branches from `main` after the PR 1 merge.

### Leo decides

- **L1 (request a). Which PERM ids gate request, decision and withdrawal.** Recommended (A): request and withdraw use PERM-115 (the matrix says "Request deactivation", only Admin holds it); the decision uses the existing approvals route (PERM-100 plus the `mayDecide` rule: Admin only, kind PERM-115). No new id, no PERMISSIONS change. AMB-15 stays open for S, M, Sr. Option B: let Supervisor, Manager and Senior request (the AMB-15 suggestion): a PERMISSIONS change, BLOCKED until you approve it.
- **L2 (request b). Who requests, and an Admin deactivating themselves.** Recommended (A): an Admin requests and a different Admin decides (rule 9); a request whose subject is the requester's own employee or user is refused at request time with `BLOCKED_BY_RULE` (WF-012 "cannot deactivate self", FS-21 rule). The last-active-Admin and last-EXECom guards are re-checked in the approval transaction; if they fail the approval answers `BLOCKED_BY_RULE`, rolls back and the request stays pending. With one Admin only, nobody can decide: an Admin must be created first. Option B: allow an Admin to decide their own request when no other Admin exists (breaks rule 9).
- **L3 (request c). Column or index beyond DATA-MODEL.** Recommended (A): none. The kind check and pending-unique index of `approval_requests` already cover it; user requests reuse kind `EMPLOYEE_DEACTIVATION` with subject type `users` (the request says "the existing kind"). Option B: a separate `USER_DEACTIVATION` kind (a migration of the kind check, a schema change; not recommended).
- **L4 (request d). How "sessions end" works.** Recommended (A): reuse `SessionsRepository.endAllForUser(tx, userId, 'deactivated', now)` exactly as FS-21 `setStatus` does, in the approval transaction, with audit `SESSION.ENDED_BY_ADMIN` (ids and counts only). Option B: only block sign-in and let sessions expire (a live session would keep working until the read-time check; not recommended).
- **L5. The direct deactivation routes. LEO'S PICK: B (REVISE of 2026-12-26).** Option A (not chosen): after FS-36 `POST /employees/:id/deactivate` and the `deactivated` branch of `PUT /admin/users/:id/status` answer `BLOCKED_BY_RULE` ("Use a deactivation request."), so approval is the only way to deactivate; reactivation stays direct. Existing FS-35 and FS-21 tests for the direct path are updated in the same PR. Option B (chosen): keep both direct routes unchanged as an Admin emergency path (a one-person path next to the two-person one; the audit still shows it), and add the approval path next to them. Reason: with L2 A a single Admin can never decide their own request, so blocking the direct routes would make deactivation impossible while only one Admin exists; B also leaves FS-35 and FS-21 behavior and tests untouched. PLAN section 15 records that Leo may later close the direct routes once two Admins exist.
- **L6. A linked user when an employee is deactivated.** WF-008 says this is not stated. Recommended (A): approving an employee deactivation also deactivates the linked active user (same person) in the same transaction, with sessions and delegations ended; the guards of L2 apply. Option B: leave the user (an active user for a deactivated employee: the read-time check from FS-20 already gives no delegated access, but sign-in stays possible). Option C: refuse the employee request while an active user is linked, so the user request must go first.

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-36`, on branch `claude/fs-36` (PR 2 on a new branch from updated `main`). Read first: `approvals/approval-ports.ts` and `approvals.service.ts`, `delegations/delegation-approval.hook.ts` (the pattern for a hook), `queue/queue.service.ts`, `employees.service.ts` (`transition`, `planPersonLink`), `admin/users-admin.service.ts` (`setStatus`) and `delegations.service.ts` (`endRow`); reuse them, no second path.

1. **T1 Pure rules (items 1, 2).** `packages/shared/src/deactivation-rules.ts`: request body check (`subject_type`, `subject_id` pattern, reason 1 to 500 characters), self-subject check, eligibility (active only, one pending). No I/O, no clock. Table-driven tests. Commit: `FS-36 T1: deactivation rules`.
2. **T2 Request, withdraw, hook (items 1, 3, 4).** `apps/api/src/deactivations/` (controller, service, hook, module), registered in `app.module.ts`; routes with `@Perm('PERM-115')`; `onCreate`, `onRejected`, `onWithdrawn`; requester-only withdraw. Commit: `FS-36 T2: deactivation request and withdraw`.
3. **T3 Employee approval (items 2, 4).** `onApproved` for subject `employees`: status change through `EmployeesService` (new public `deactivateInTx(tx, id, reason, actor)` reusing `transition`), `status_history`, audit, `enqueueForDeactivation`. Guards re-checked. Ends PR 1 with status rows "PR 1 of 2". Commit: `FS-36 T3: employee deactivation approval`.
4. **T4 User approval (items 2, 4; L2, L4, L6).** `onApproved` for subject `users`: status change through `UsersAdminService` (public `deactivateInTx`), last-Admin and last-EXECom guards, sessions end, `enqueueForDeactivation`; linked user on employee approval per L6. Commit: `FS-36 T4: user deactivation approval and sessions`.
5. **T5 Delegations end (item 2; DL-08).** `DelegationsService.endAllForUserInTx(tx, userId, reason, actor)` ends pending, scheduled and active delegations of the user as delegator or delegate (audit `DELEGATION.ENDED`, history row each, a pending request withdrawn); called from both approvals. Commit: `FS-36 T5: deactivation ends delegations`.
6. **T6 Log safety (item 5; L5 B).** The direct deactivation routes and their FS-35 and FS-21 tests stay unchanged (no edit to those routes or tests); extend the FS-05 log-safety test and redaction list. Commit: `FS-36 T6: log safety`.
7. **T7 Docs and closure (item 7).** Status documents, WORKFLOWS, API-CONTRACT, FS-18 PERM test lists the two routes, PLAN section 15 (including the note that Leo may later close the direct routes once two Admins exist). Check: the full acceptance list. Commit: `FS-36 T7: status documents`.

Model plan: build sonnet; review opus (high risk: approvals, sessions, permissions use); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): request body, self-subject, eligibility. Integration (`npm run test:db`, values such as "Test Person 001", "TEST-0001", mobile "09000000001"): request creates one pending `EMPLOYEE_DEACTIVATION` row; a second pending request for the same subject answers CONFLICT; request for self refused; request for an unknown or already deactivated subject refused; withdraw only by the requester and only while pending; approve by a different Admin deactivates the employee, writes `status_history`, field history and audit rows in one transaction; approval by the requester refused (rule 9); approval without a reason refused; reject leaves the employee active; the queue call runs (a test hook registered in the test places one item with previous owner and cause); user approval ends every open session and the next request with that token answers UNAUTHENTICATED; delegations of the user as delegator or delegate end, a pending one is withdrawn; last active Admin and last EXECom holder answer `BLOCKED_BY_RULE` and the whole approval rolls back; a forced failure in the last step rolls back every earlier write; the existing FS-35 and FS-21 direct-route tests pass unchanged (L5 B); permission denied for Officer, Supervisor, Manager, Senior on request and for no-session; the FS-18 PERM test lists both new routes; log-safety test over both routes and every failure path.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-36`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B). Risk: high, so Code does not merge. One PR at a time.
- Release policy: no deploy.
- Commits: `FS-36 T1: deactivation rules`, and so on. Status document updated in the same PR: `docs/PROJECT-STATE.md`.

Risk: high
CI required: yes
Files in scope: apps/api/src/deactivations/, apps/api/src/approvals/, apps/api/src/employees/, apps/api/src/admin/, apps/api/src/delegations/, apps/api/src/queue/, apps/api/src/auth/, apps/api/src/authz/, apps/api/src/observability/, apps/api/src/app.module.ts, packages/shared/src/, docs/plan-fs-36.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/WORKFLOWS.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Request WF-008 and WF-012 as an approval of the existing kind; Admin decides; no self-approval; withdraw | T1, T2, L1, L2, L3 |
| 2. On approval: deactivated, status history, queue hook, sessions end, delegations end, one transaction | T3, T4, T5, L4, L6 |
| 3. Register the ApprovalSubjectHook (section 15 item 11) | T2 |
| 4. History and audit in the same transaction, ids and field names only | T2, T3, T4, T5 |
| 5. No personal data in logs, FS-05 test and redaction list extended | T6 |
| 6. Fake synthetic test values only | Tests |
| 7. Status documents in the same PR | T7 |
| 8. Out of scope respected (FS-39, FS-37, WF-011, no PERM change, no dependency, no error mapping change) | Scope item 8 |
| 9. Leo decides (a) PERM ids | L1 |
| 10. Leo decides (b) requester and self-approval | L2 |
| 11. Leo decides (c) column or index | L3 |
| 12. Leo decides (d) sessions end | L4 |
| 13. Acceptance commands, no 100755, CI green, `FS-36` commits, at most two PRs, no stacked PRs, no web screens | Tests, Merge plan, Effort |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-35, FS-24, FS-19, FS-21, FS-20 merged; synthetic data only | READY | #222, #223, D096, D097, code present in `apps/api/src` | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| AMB-15 requester role | READY | Leo's REVISE 2026-12-26: L1 A | no PERMISSIONS change |
| Direct deactivation routes vs approval | READY | Leo's REVISE 2026-12-26: L5 B, routes kept | |
| New PERM id, new dependency, new kind, migration | NOT REQUIRED | L1 A, L3 A | BLOCKED if found needed |
| Secrets, accounts, hosting, costs | NOT REQUIRED | API and database only | |

Owner checklist: picks fixed by Leo's REVISE (L1 A, L2 A, L3 A, L4 A, L5 B, L6 A). Reply `APPROVED` to build.

APPROVED by lheiiyy on 2026-12-26

## Status

PR 1 of 2 merged (#225, 092e022). PR 2 of 2 built (T4 to T7: user path, linked user, sessions and delegations end, log safety, status documents); `npm ci`, lint, typecheck, `lint:layers`, `check:deps`, `npm ls --all`, `npm test` exit 0; `npm run test:db`: 1210 passed (77 suites).
