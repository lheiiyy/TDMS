# Plan: fs-20

Task ID for commits: `FS-20` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-20, ROADMAP row 5-004), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK; each has a recommended option. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-19 merged, PR #186, 303158f).

Recorded decisions (Leo): **CD-24** (CFG-105, 2026-12-21): a delegation lasts at most 30 days; an Admin-editable setting registered with the documented default 30 through the existing settings versioning (no schema change); an end date is required; a longer request is refused with VALIDATION; a missing value fails closed with CONFIG_MISSING. **AMB-14** (earlier): re-delegation is denied and FLAG-001 is never delegated.

## Goal

- Problem: the approval core (FS-19) has a DELEGATION kind but no delegation record, and the authorization check (FS-18) sees only the session user's own role, so leave cover (D015) cannot be granted, approved, ended or enforced.
- Users: S, M and Sr request a delegation (PERM-101); the approver of DL-02 decides it in the FS-19 inbox (M or Sr for S, Sr for M, A for Sr); the requester cancels; Admin ends any delegation early (PERM-103); the delegate receives the delegator's role for the dates (DL-04).
- Scope (request items 1 to 7):
  1. ENT-029 `delegations` (prefix `DLG-`, 4 digits, MUT): from_user_id, to_user_id, role_code, start_date, end_date, reason, status, plus the MUT columns `row_version`, `created_at`, `created_by`, `updated_at`, `updated_by`, `is_active`. Migration `0020_delegations` with a down file. No column beyond DATA-MODEL.
  2. Pure rules in `packages/shared/src/delegation-rules.ts`: request checks (requester role S, M or Sr; role_code is the requester's own role, never a role held by delegation, so no re-delegation; FLAG-001 is not a role and is never added; delegate's own role lower than role_code; delegate is not the requester; no overlap with a pending or approved delegation of the same requester), dates (start not before today, end required, end not before start, length not over CFG-105), effective roles from dates (active only from start_date to end_date inclusive, Manila calendar date from `Clock`; cancelled, rejected, withdrawn, expired or not yet started gives nothing; either user deactivated gives nothing, DL-08 at read time).
  3. `DelegationService`: request (inserts the delegation and calls `ApprovalsService.create` kind DELEGATION in the same transaction), activation on approval (the registered `ApprovalSubjectHook.onApproved`; access then follows the dates), rejection (hook `onRejected`), cancel (pending: the request becomes `withdrawn` through `ApprovalsService.withdraw` and the delegation `cancelled`; approved, not started or active: `cancelled`, access removed at once), end early by Admin, expiry by date at read time (no background job).
  4. FS-18 integration: `PermissionService` grants a PERM id when any effective role (own role plus active delegated roles, recomputed on every request, DL-05) allows it; the widest scope kind wins. `ApprovalsService.decide` and the inbox pass the effective role set with the `delegated` marker, so a role held only by delegation never approves a delegation (DL-02 †, FS-19 rule unchanged).
  5. Routes with existing PERM ids only (L1); no new public route; every write writes its audit row and its `status_history` row (entity `delegation`) in the same transaction.
  6. Tests: unit for the rules (date boundaries included), integration for repository, service and endpoints in CI Postgres, with the rollback proof.
  7. Status documents in the same PR: FS-20 row (Done with the PR number), PROJECT-STATE paragraph, "Recently merged" and "Next slices" (FS-19 and FS-24 moved out of the stale "In review" line), CHANGELOG, PLAN §15 (item 7 gate closed for FS-20, item 11 updated, new FS-20 open items), CD-24 and CFG-105 marked decided in CONFIGURATION.
- Out of scope: any screen and the "Acting as" banner (FS-27), `auth.me` `acting_as` block, notifications and digests, the deactivation flow that ends a delegation (FS-36; only the read-time check is built), a background job, any new PERM id, PERM matrix change, new public route, new dependency or global error mapping change.
- Success: every request item has a named passing test (section Tests); every acceptance command exits 0; CI green on the exact head.
- Risks: a wrong effective-role calculation widens access (security impact); a date boundary off by one keeps access a day too long; a migration. Mitigations: the rules are pure and table-tested at each boundary (day before start, start, end, day after end); effective roles are read per request (no cache); the migration is reversible and tested up, down, up.
- Effort: L. One PR; if the diff is too large to review, Code stops after T3 and proposes two PRs (schema, rules, service first; authz integration, routes and docs second); no stacked PRs.

### Leo decides

- **L1. Routes and PERM ids (no new id, no matrix change).** PERM-102 and PERM-103 cells for S, M and Sr are qualified cells that the matrix keeps denied (`refine: FS-19/FS-20`). Recommended (A): `POST /api/v1/delegations` (PERM-101, request); `GET /api/v1/delegations` and `GET /api/v1/delegations/:id` (PERM-100; the service shows only rows where the caller is the delegator or the delegate, rows the caller may decide, or all rows for Admin); `POST /api/v1/delegations/:id/cancel` (PERM-101; the service allows the requester only; covers WF-007 rows 4 and 5 for the requester, reason required); `POST /api/v1/delegations/:id/end` (PERM-103, which the matrix allows for Admin only). Approve and reject stay on the FS-19 route `POST /api/v1/approvals/:id/decision` (PERM-100 plus the DL-02 rule, as Leo approved in FS-19); no `delegation.approve` route. Gap under A: "M (for S)" ending another person's delegation (WF-007 row 5, PERM-103 cell "requester, M") is not available, it stays denied (fail closed) and is listed in PLAN §15. Option B: refine the PERM-102 and PERM-103 cells in the matrix seed to allow with a service rule; that is a PERM matrix change, so the slice is BLOCKED until Leo approves it.
- **L2. Stored status values of `delegations.status`.** DATA-MODEL says the decision is not stored here and only `cancelled` is kept, the rest derived. Recommended (A): two stored values, `requested` (default) and `cancelled`; approved, rejected or withdrawn is read from `approval_requests` (subject_type `delegation`, subject_id the DLG id); scheduled, active and ended are derived from the dates; an early end (cancel or Admin end) stores `cancelled`, and the audit action (`DELEGATION.CANCELLED` or `.ENDED`) and the history remark tell them apart. Option B: also store `ended`; that adds a status value DATA-MODEL does not list (authority document edit).
- **L3. Length rule of CFG-105 (calculation rule).** Recommended (A): the length is the number of calendar days from start_date to end_date, both counted, and must be at most CFG-105 (30: start 1 Jan, end 30 Jan is allowed; end 31 Jan is refused). The delegation is active on every date from start_date to end_date inclusive (Manila date). Option B: end_date minus start_date at most 30 (31 days counted).
- **L4. Audit columns `acting_as_role` and `delegation_id` (DL-06, ENT-117).** PROJECT-STATE open issue (11) says the delegation slice adds them to `audit_log` by migration, but ENT-117 does not list them and the issue forbids a schema change beyond ENT-029. Recommended (A): FS-20 does not add them; the actor on every row stays the delegate's own user id and Employee ID (already true); DL-06 becomes a PLAN §15 open item for a later slice with its own schema OK. Option B: add both nullable columns to `audit_log` in migration 0020 and fill them when a PERM id is granted only through a delegated role; schema change beyond ENT-029 and an ENT-117 edit, so BLOCKED until Leo approves it.
- **L5. A delegated role deciding a CAPAR closure.** The FS-19 rule refuses every approval through a role held only by delegation; DL-02 † names delegations only, and DL-04 gives the delegate the delegator's role. Recommended (A): keep the FS-19 rule unchanged (fail closed; the CAPAR module is not built) and record the question in PLAN §15 for the CAPAR slice. Option B: change `mayDecide` so a delegated S+ role may decide a CAPAR closure (a permission change in FS-19 code).
- **L6. AMB-14 wording.** DL-07 and AMB-14 in PERMISSIONS still say "not approved". Recommended (A): mark both decided (Leo, AMB-14: deny re-delegation and FLAG-001 delegation) in one line each of PERMISSIONS §5 and §11, and WF-007 "While Active". Option B: leave PERMISSIONS unchanged (it already implements deny).
- **Other points (no decision needed):** ids from the existing `DLG` counter (0005, 4 digits); CFG-105 is registered in `setting-registry.ts` (integer, `positiveIntegerRule`, default `30` as seed data only, like CFG-062 in FS-25); a missing row gives CONFIG_MISSING; audit actions `DELEGATION.REQUESTED`, `.APPROVED`, `.REJECTED`, `.CANCELLED`, `.ENDED` (`.STARTED` and ended by date are derived and not written, there is no job); the WF-007 overlap check covers the requester's non-cancelled delegations whose request is pending or approved.

### ENT-029 column check (DATA-MODEL)

Fields from_user_id, to_user_id, role_code, start_date, end_date, reason, status; FK from_user_id and to_user_id to `users`, role_code to `roles`; MUT profile. No column is missing for the request: the decision (who, when, outcome) is in `approval_requests`, the cancel actor and reason are in `updated_by`, `status_history` and `audit_log`. `legacy_ref` (imported rows only) is not added, as in FS-19. Gaps outside ENT-029: DL-06 audit columns (L4) and the stored status values (L2).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-20`, on branch `claude/fs-20`.

1. **T1 Pure rules (items 2, 6).** `packages/shared/src/delegation-rules.ts`, `delegation-rules.test.ts`, export in `index.ts`. Check (pass/fail): unit tests pass for request checks (requester O, A, SH, AM refused; role_code not the requester's own role refused; a delegated role refused; delegate role not lower refused; self refused; overlap refused, adjacent dates allowed), dates (start yesterday refused, today allowed; end missing or before start refused; 30 days allowed, 31 refused per L3; CFG-105 missing gives CONFIG_MISSING), effective roles (day before start none, start day and end day active, day after end none; cancelled, rejected, withdrawn, pending none; deactivated party none; FLAG-001 never added); `npm run lint:layers` exits 0.
2. **T2 Migration 0020 (item 1).** `db/migrations/0020_delegations.up.sql` and `.down.sql`, `apps/api/prisma/schema.prisma`, registration in `tools/migrate.int.test.mjs` and `apps/api/src/database/schema-lint.int.spec.ts`. CHECKs: id `^DLG-[0-9]{4}$`, from <> to, end_date >= start_date, reason not blank, status in (`requested`, `cancelled`), role_code in (supervisor, manager, senior); FKs; index (to_user_id, start_date, end_date) for the effective-role read. Check: `npm run test:db` migrates up, down, up; a CHECK refuses each bad row.
3. **T3 Repository, DelegationService, hook, CFG-105 (items 3, 5, 6).** `apps/api/src/delegations/` (repository, service, module, `ApprovalSubjectHook` for DELEGATION), `apps/api/src/settings/setting-registry.ts`, `apps/api/src/app.module.ts`. Check: integration tests: request writes the delegation, the pending APR row, one history row and one audit row in one transaction; approve and reject through the FS-19 decision write `DELEGATION.APPROVED` / `.REJECTED`; cancel of a pending one leaves the request `withdrawn`; cancel of an active one removes access on the next read; a stale `row_version` answers CONFLICT; a forced failure after the history insert rolls back the delegation, the APR row, the history row and the audit row together (rollback proof).
4. **T4 FS-18 and FS-19 integration (items 4, 6).** `apps/api/src/authz/permission.service.ts` (effective roles through an `EffectiveRolesPort` provided by the delegations module, no repository call across modules), `apps/api/src/approvals/approvals.service.ts` (approverRoles and inbox from effective roles with the `delegated` marker). Check: a delegate gets a PERM id of the delegator's role only inside the dates and loses it on the next request after cancel; a delegated M cannot approve an S delegation (DL-02 †); the requester cannot approve their own; the PERM-102 matrix cells are unchanged (`permission-matrix.doc.spec.ts` passes untouched).
5. **T5 Controller and PERM wiring (items 5, 6).** `apps/api/src/delegations/delegations.controller.ts` with the routes of L1, validation, envelope; `apps/api/src/authz/perm-registry.spec.ts` lists them. Check: endpoint tests per role (S, M, Sr request; O refused; only the requester cancels; only Admin ends; list shows only allowed rows; a row outside scope answers NOT_FOUND); no new public route; the PERM test passes.
6. **T6 Docs and status (item 7).** DATA-MODEL ENT-029 schema note, WORKFLOWS WF-007, API-CONTRACT §8.2 rows, CONFIGURATION CD-24 and CFG-105, PERMISSIONS DL-07 and AMB-14 (only under L6 A), `db/migrations/README.md`, PROJECT-STATE (row, paragraph, "Recently merged", "Next slices"), CHANGELOG, PLAN §15. Check: `npm test` passes; docs lint passes; the FS-20 row says Done with the PR number.

Model plan: build sonnet; review opus (high risk); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `delegation-rules.test.ts` (request checks, re-delegation, FLAG-001, date boundaries, CFG-105 length, effective roles by date and status).
- Integration (`apps/api`, CI Postgres, `npm run test:db`): migration up and down, repository, service (audit and history in one transaction, rollback proof, CONFLICT on stale `row_version`, withdrawn on cancel), authz with effective roles (inside, before and after the dates; immediate loss after cancel), approvals with the delegated marker, endpoints per role, PERM registry test.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-20`; merge method: merge commit (not squash); conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit PASS, then Leo taps Merge himself (D084). Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-20`, for example `FS-20 T1: delegation rules (DL-01, DL-02, DL-07, CFG-105)`.

Risk: high
CI required: yes
Files in scope: apps/api/src/delegations/, apps/api/src/approvals/, apps/api/src/authz/, apps/api/src/settings/setting-registry.ts, apps/api/src/app.module.ts, apps/api/src/database/schema-lint.int.spec.ts, apps/api/prisma/, packages/shared/src/, db/migrations/, tools/migrate.int.test.mjs, docs/plan-fs-20.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/CONFIGURATION.md, docs/DATA-MODEL.md, docs/WORKFLOWS.md, docs/API-CONTRACT.md, docs/PERMISSIONS.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. ENT-029 migration, reversible, no extra column | T2 (column check above; gaps L2, L4) |
| 2. Pure rules (self-approval incl. delegated role, no re-delegation, no FLAG-001, dates, effective roles) | T1, T4 (self-approval through the FS-19 rule) |
| 3. DelegationService (request via FS-19, activation, cancel to withdrawn, expiry at read time) | T3 |
| 4. FS-18 effective roles, delegated marker to FS-19, PERM-102 revisit without matrix change | T4, L1 |
| 5. Existing PERM ids, no public route, audit and history in one transaction | T3, T5, L1 |
| 6. Unit and integration tests, date boundaries, rollback proof | T1, T3, T4, T5 |
| 7. Status documents, CD-24 and CFG-105 decided | T6 |
| Acceptance (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `check:deps`, `lint:layers`, `npm ls --all`, no 100755, CI green, `FS-20` commits) | all tasks, Tests, Merge plan |

## Readiness

| Row | Status | Note |
| --- | --- | --- |
| Repo identity (lheiiyy/tdms) | READY | Clone and issue match |
| FS-19 approvals core, hooks, withdraw | READY | Merged (PR #186) |
| FS-18 authz, FS-08 audit and history, UnitOfWork, `DLG` counter | READY | On main |
| CD-24 (30 days) and AMB-14 | READY | Decided by Leo |
| Routes and PERM ids | NEEDS SETUP | L1 (A keeps existing ids and the matrix; B is BLOCKED) |
| Stored status values, length rule | NEEDS SETUP | L2, L3 |
| DL-06 audit columns | NEEDS SETUP | L4 (A defers; B is BLOCKED, schema beyond ENT-029) |
| New dependency, new PERM id, new public route, global error mapping | NOT REQUIRED | None planned; BLOCKED if one is needed |
| CI and Postgres service | READY | `ci.yml` |
| Browser tests | NOT REQUIRED | No screen |

Readiness: ready to build once Leo answers L1 to L6; the recommended options (all A) need no schema change beyond ENT-029, no PERM id and no matrix change. Reply `APPROVED` to take the recommended options, or `REVISE:` with your choice.

APPROVED by lheiiyy on 2026-12-21 (L1 to L6, recommended option A on every point).

## Status

- Built in the planned order: T1 `FS-20 T1` (rules), T2 (migration 0020), T3 to T5 in one commit (service, hook, effective roles, routes; they share files), T6 docs.
- Decisions: L1 to L6 as recommended; CD-24 (30 days) and AMB-14 decided.
- Deviations: (1) T3 to T5 are one commit. (2) Three spec files outside the scope line were edited because they list registered settings or raise DELEGATION requests: `apps/api/src/settings/setting-registry.auth.spec.ts`, `apps/api/src/working-days/working-day.service.spec.ts`, `apps/api/src/approvals/approvals.int.spec.ts`. (3) `apps/api/src/approvals/approvals.repository.ts` got a one-line fix (the inbox query bound an unused value for a role with no approval right, giving a 500 once such a role could reach the route). (4) `apps/api/prisma/` needed no change (no models are kept there).
- Tests: `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` all exit 0 locally; no file mode 100755 added.
