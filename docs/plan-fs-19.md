# Plan: fs-19

Issue #185. Task ID for commits: `FS-19` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-19, ROADMAP row 5-009), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK; each has a recommended option.

Recorded decision (Leo, 2026-12-18, ISS-P2-09, "approved"): a pending approval request whose delegation is cancelled gets the new status `withdrawn`. The statuses of `approval_requests` become pending, approved, rejected, withdrawn. A withdrawn request is final and its transition is written to `status_history` with the reason.

## Goal

- Problem: delegations (FS-20), employee deactivation (FS-36) and CAPAR closure need one shared decision record, and nothing yet stores, decides or lists approval requests.
- Users: any role that raises or decides a request as docs/PERMISSIONS.md allows (approver inbox, PERM-100); Admin for EMPLOYEE_DEACTIVATION.
- Scope (request items 1 to 7):
  1. ENT-114 `approval_requests` (prefix `APR-`; kind, subject_type, subject_id, requested_by, status, decided_by, decided_at, remark, plus the MUT columns `row_version`, `created_at`) with the status `withdrawn` (migration 0019, with a down file). Three kinds only (DELEGATION, EMPLOYEE_DEACTIVATION, CAPAR_CLOSURE); a database CHECK refuses any other kind.
  2. Pure rules in `packages/shared/src/approval-rules.ts`: allowed transitions (pending to approved, rejected or withdrawn only; the other three statuses are final), self-approval refused, the CAPAR closure exception of D072 / AR-15, the delegation approver rule (next-higher role, DL-02) and the deactivation approver rule (Admin, E-03).
  3. `ApprovalService` (create, decide, withdraw, list inbox with cursor paging). Every transition writes `status_history` and the `audit_log` row in the same transaction as the change.
  4. Routes use only PERM ids that exist; no new public route (see L1).
  5. Tests: unit for the rules, integration for service and endpoints, including a rollback proof that the audit row and the history row share the transaction.
  6. Not built: the delegation module (FS-20), the CAPAR module, the deactivation flow (FS-36). FS-19 leaves a documented hook for each (the `ApprovalSubjectHook` registry, L3).
  7. Status documents in the same PR: FS-19 row, PROJECT-STATE paragraph, CHANGELOG, PLAN §15, ISS-P2-09 marked decided, plus the one-row FS-25 fix (see Deviations).
- Out of scope: any screen (PH-16), notifications, the delegation, CAPAR and deactivation modules, effective roles by delegation (FS-20), a fourth kind, any new PERM id, any new dependency.
- Success: every request item has a named passing test (section Tests); every acceptance command exits 0; CI green on the exact head.
- Risks: a wrong approver rule would let a person approve their own request (permission and security impact); a migration on a status CHECK. Mitigations: the rules are pure and table-tested; self-approval is also refused in the service; the migration is reversible and the down file is tested.
- Effort: M, one PR. If the diff is too large to review, Code stops after T5 and proposes a split into two PRs (schema, rules and service first; routes and docs second); no stacked PRs.

### Points that need Leo's separate OK (Leo decides)

- **L1. Routes and PERM ids.** No PERM id exists for "decide a deactivation request" (PERM-115 is the request, Admin only) or for "create" and "withdraw" by a module. Recommended (A): three routes only, all with existing ids: `GET /api/v1/approvals` (inbox, PERM-100, a user sees only requests that role may decide), `GET /api/v1/approvals/:id` (PERM-100, same filter) and `POST /api/v1/approvals/:id/decision` (PERM-100 to enter, then the service requires the kind's own right: DELEGATION needs PERM-102, CAPAR_CLOSURE needs PERM-024, EMPLOYEE_DEACTIVATION needs the Admin role of PERM-115; each checked server side from the permission matrix). Create and withdraw are service methods only, called by FS-20, FS-36 and the CAPAR module; there is no route for them. Option B: also expose create and withdraw routes, which needs new PERM ids, so the slice would be BLOCKED until Leo adds them. Option C: add a new PERM id for decide. A is the only option that stays inside the issue's limits.
- **L2. Self-approval through a delegated role (†) and effective roles.** Delegations are not built (FS-20), so FS-19 reads only the approver's own role. The rule function takes the approver's role set as an input, so FS-20 can pass effective roles; the "never through a role held only by delegation" check is tested in the rule with a role set that marks a role as delegated, and the service passes none until FS-20. Recommended (A). Option B: leave the delegated-role case out of the rule until FS-20.
- **L3. CAPAR closure needs to know who moved the case to Endorsed.** ENT-114 has no column for it and a column would be a schema change beyond the packet. Recommended (A): the closing service asks a port (`CaseEndorsementPort`, returns the endorser's user id and role or null) registered by the future CAPAR module; until it exists, a CAPAR_CLOSURE request is created with that fact passed in by the caller and checked at decision time through the port, and with no port registered the decision answers `CONFLICT` (nothing is guessed). Option B: store the endorser in `remark`; rejected, it would turn free text into a rule input.
- **Other points (no decision needed):** statuses are checked by a database CHECK plus the rules; ids come from the existing `APR` counter (migration 0005 lists it, no year); `decided_by` and `decided_at` are null while pending and are set together with the status on approved, rejected or withdrawn (for withdrawn, `decided_by` is the actor and `remark` the reason); the audit action names are `APPROVAL.CREATED`, `.APPROVED`, `.REJECTED`, `.WITHDRAWN`.

### Architecture (short)

Controller (PERM guard, validation, envelope) -> `ApprovalService` (rules, kind hooks, audit and history in one `UnitOfWork` transaction) -> pure rules (`packages/shared`) / `ApprovalsRepository` (only the database driver) with `Clock` and `Ids`. `HistoryWriter` and the audit writer are used as they are. Optimistic concurrency by `row_version`: a second decision on the same row answers `CONFLICT`, never a double decision. Cursor paging follows `BaseRepository.list`.

## Tasks

All tasks: agent Code, in this order, one commit each, on branch `claude/fs-19`.

1. **T1 Pure rules (item 2, 5).** `packages/shared/src/approval-rules.ts` and `approval-rules.test.ts`; export from `index.ts`. Check: unit tests pass for every transition pair (only pending to approved, rejected, withdrawn); self-approval refused for each kind; the CAPAR exception (endorser S, M, Sr or A may close; Officer endorser means S or higher closes; an Officer may not close); delegation approver table (S by M or Sr, M by Sr, Sr by A, DL-02); deactivation Admin only; a delegated-role set cannot approve its own request; `npm run lint:layers` exits 0.
2. **T2 Migration 0019 (item 1).** `0019_approval_requests.up.sql` and `.down.sql`: table, ENT-114 columns, CHECKs for kind and the four statuses, `decided_*` consistency (pending has neither; approved, rejected and withdrawn need both), foreign keys to `users`, an index for the inbox (status, kind, created_at, id). Check: `npm run test:db` migrates up, down and up; the schema lint test lists the table; a CHECK refuses a fourth kind and a fifth status.
3. **T3 Repository and Prisma (item 3).** `ApprovalsRepository` (insert, get with `FOR UPDATE`, update with `row_version`, list by status and kinds with cursor). Check: repository integration test, including a stale `row_version` refused.
4. **T4 ApprovalService (items 3, 6).** create, decide, withdraw, list inbox; `ApprovalSubjectHook` registry and `CaseEndorsementPort` (L3); `HistoryWriter` (entity `approval_request`, from, to, remark, user) and the audit row in the same transaction. Check: each transition writes exactly one history row and one audit row; a forced failure after the history insert rolls back the change, the history row and the audit row together (rollback proof); a decision on a final row answers `CONFLICT`; the hook is called inside the transaction.
5. **T5 Controller and PERM wiring (item 4).** The three routes of L1, validation, envelope, scope kind `all`. Check: integration tests per role (allowed role decides; an out-of-rule role gets the forbidden envelope; the requester cannot decide; the inbox lists only requests the caller's role may decide); the PERM test lists the routes and their ids; no new public route.
6. **T6 Docs and status (item 7).** DATA-MODEL ENT-114 (status list, `withdrawn`, columns, hook), WORKFLOWS WF-007 (remove the † inference note on row 4: the request becomes `withdrawn`), ISSUE-REGISTER ISS-P2-09 decided, API-CONTRACT (the three routes), db/migrations/README note, FS-19 Slice status row, its PROJECT-STATE paragraph, "Recently merged" and "Next slices", CHANGELOG, PLAN §15. Check: `npm test` passes; docs lint passes.

Model plan: build sonnet; review opus (Risk: high, migration, permissions and approvals are hard stops for opus review); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `approval-rules.test.ts` (transitions, self-approval, CAPAR exception, delegation and deactivation approver rules, delegated-role case).
- Integration (`apps/api`, CI Postgres, `npm run test:db`): migration up and down, repository, service (history and audit in one transaction, rollback proof, concurrent decisions), endpoints per role, PERM registry test.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head. Nothing here needs an external account.

## Merge plan

- Branch `claude/fs-19`; merge method: merge commit (not squash); merge conditions: the Lead's APPROVED verdict on the exact head, green CI, the owner proxy audit PASS, then Leo taps Merge himself (D084).
- Release policy: no deploy.
- Commits: every message starts with `FS-19`.

Risk: high
CI required: yes
Files in scope: apps/api/src/approvals/, apps/api/src/app.module.ts, apps/api/src/authz/, apps/api/prisma/, packages/shared/src/, db/migrations/, docs/plan-fs-19.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/DATA-MODEL.md, docs/WORKFLOWS.md, docs/ISSUE-REGISTER.md, docs/API-CONTRACT.md

## Deviations

- One status-document row outside FS-19: the FS-25 row of the Slice status table in `docs/PROJECT-STATE.md` still says "In progress ... Leo taps Merge" although PR #184 was merged on 2026-12-20 (merge commit 00699366bb2b63ea1d6d1b1a59b87d44032134bb). It is set to "Done | PR #184 (issue #183)", as the issue asks; the "In review" and "Next slices" paragraphs are corrected in the same line of work.

## Readiness

| Row | Status | Note |
| --- | --- | --- |
| Repo identity (lheiiyy/tdms) | READY | The clone and the issue match |
| ISS-P2-09 (`withdrawn`) | READY | Decided by Leo, 2026-12-18 |
| FS-18 authorization, FS-08 audit and history, UnitOfWork | READY | Merged on main |
| Routes and PERM ids | NEEDS SETUP | Leo decides L1 (recommended A uses existing ids only) |
| CAPAR endorser fact | NEEDS SETUP | Leo decides L3 (port, no schema change) |
| Schema change | READY | Only `approval_requests` and `withdrawn`, as the issue allows; migration 0019 with a down file |
| New dependency, new PERM id, new public route, global error mapping | NOT REQUIRED | None planned; BLOCKED if one is needed |
| `APR` id counter | READY | Already in the 0005 CHECK |
| CI and Postgres service | READY | `ci.yml` has the Postgres 16 service and the `e2e` job |
| Browser tests | NOT REQUIRED | No screen changes |

Owner checklist (answered: `APPROVED` with the recommended options, 2026-12-20): reply `APPROVED` to take the recommended options on L1 to L3, or `REVISE:` with your choice.

APPROVED by lheiiyy on 2026-12-20

## Status

Built on `claude/fs-19` (T1 rules, T2 migration 0019, T3 to T5 repository, service, ports, routes, T6 docs). `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and `npm run lint:layers` pass locally; CI result is on the PR.

Deviations from the plan:
- DELEGATION is decided by the DL-02 rule and PERM-100, not by a PERM-102 matrix read: the PERM-102 cells for M, Sr and A are qualified cells that the matrix keeps denied until FS-20 (`permission-matrix.ts`). The matrix is not changed. PERM-024 and PERM-115 are read from the matrix as planned.
- Review round 1 (Leo's CONTINUE on issue #185, 2026-12-20): a Supervisor's delegation is decided by a Manager or a Senior Training Manager (PERM-102 and the approved plan, option A); the rule, test, inbox filter and the DL-02 wording in `docs/PERMISSIONS.md` follow that (the file is outside the `Files in scope:` line; Leo asked for the wording change; the PERM matrix is not changed). The DELEGATION deviation above (PERM-100 plus DL-02, matrix unchanged) is approved by Leo; FS-20 revisits it when delegations exist.
- Review round 1 fixes: the decider's remark is written as given (no coalesce with the requester's remark); `requester_role` is the role at decision time, noted in the repository for FS-20; the inbox no longer lists a request the approver raised (except a CAPAR closure).
- T3 to T5 are one commit.
- Two files outside the `Files in scope:` line list the new table and migration for their existing tests: `tools/migrate.int.test.mjs` and `apps/api/src/database/schema-lint.int.spec.ts`. The `apps/api/src/approvals/` folder holds the new module as planned.
- A service-level refusal writes no `PERMISSION.DENIED` row (it would roll back with the refusal); the route guard still audits a denial at PERM-100.
