# Plan: fs-22

Task ID for commits: `FS-22` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-22, mapping rows 5-005 and 5-007), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK; each has a recommended option. Repo confirmed: lheiiyy/tdms, started from updated `main` (FS-26 merged, 6e9a41a). Recorded decisions (Leo): D094 (a) Admin is the one role that edits the matrix, with an audit row and a last-Admin guard; (b) every `?` cell stays DENY; (c) "Supervisor or higher" includes System Admin. AMB-14: FLAG-001 is never delegated.

## Goal

- Problem: the EXECom flag (`users.execom_officer`, D037) can only be set by SQL, and the permission matrix (`role_permissions`, ENT-026) can only be changed by a seed. Admin needs two audited, guarded routes, so a wrong matrix or a missing EXECom officer can be fixed without a developer.
- Users: System Admin (set or clear FLAG-001, read and edit the matrix); the system (checks). No other role edits.
- Scope (request items 1 to 7):
  1. **EXECom flag backend.** `PUT /api/v1/admin/users/:id/execom-flag` with `{execom_officer: boolean, reason, row_version}`. Admin only. Reason required. The audit row (`USER.EXECOM_FLAG_SET` or `USER.EXECOM_FLAG_CLEARED`, old and new value, reason) is written in the same transaction as the change; `row_version` rises by 1 and a stale version answers `CONFLICT`. Clearing the last active holder is refused with `BLOCKED_BY_RULE` (existing code and mapping, `rule_id: "RULE-FLAG-LAST-HOLDER"`; the exact rule id is checked against RULES in the build). Setting a flag on a deactivated user is refused (`VALIDATION`). FLAG-001 never appears in delegation or effective-role data; a test proves that the delegation routes still refuse `FLAG-001` and that `effective roles` carry no flag value.
  2. **Matrix read.** `GET /api/v1/admin/permission-matrix` returns, for every PERM id and each of the five matrix roles (O, S, M, Sr, A), the cell in force now: `{permission_code, role_code, decision, scope_kind, effective_from}`, read from the database on the request (AR-08), never from the seed file. Store Head and Area Manager have no cells and are not listed.
  3. **Matrix edit.** `PUT /api/v1/admin/permission-matrix` with `{reason, edits: [{permission_code, role_code, decision, scope_kind}]}`, one to ten cells in one transaction (all or none). Each accepted cell is a new `role_permissions` row with `effective_from = now()` and `supersedes_id` set to the row it replaces, so the table stays insert-only and **no schema change is needed**. One audit row `PERMISSION_MATRIX.EDITED` per request (old and new value of every cell, reason). The change is effective on the next request because the guard reads the table on every request. Two edits to the same cell inside one clock tick answer `CONFLICT` (unique key on role, PERM id and `effective_from`), not a silent overwrite.
  4. **Pure rules** in `packages/shared/src/matrix-admin-rules.ts`: `canClearExecomFlag` (last active holder), `validateMatrixEdits` (shape, known PERM ids and roles, known scope kinds, reason length, at most ten edits, no duplicate cell), `wouldLockOutAdmin` (the lock-out guard, see L1), `isLockedCell` (see L2). No I/O and no clock; unit tests for each.
  5. **PERM ids, no new id.** The flag route uses PERM-117 (set FLAG-001). The matrix read and edit routes use PERM-118. Both are Admin only in the matrix and need the `all` scope. No new PERM id, no new public route, no new dependency, no global error mapping change (`BLOCKED_BY_RULE`, `CONFLICT`, `VALIDATION` and `FORBIDDEN` already exist).
  6. **Tests** (section Tests).
  7. **Status documents** in the same PR: the FS-22 row in the Slice status table (Done with the PR number), a PROJECT-STATE paragraph, "Recently merged" and "Next slices", `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 (G-06 closed; the web screens stay with FS-21 and later; hand-off of the last-holder rule to FS-21 user deactivation), API-CONTRACT rows, and DATA-MODEL / PERMISSIONS only for a wording line if Leo asks.
- Out of scope: any web screen (the matrix editor and the flag toggle UI are later slices); user creation, deactivation and role change (FS-21); a new PERM id; a schema change; changing the seeded matrix file or PERMISSIONS.md cells; editing cells of Store Head or Area Manager; email notices; a new dependency.
- Success: every request item has a named passing test; every acceptance command exits 0; CI green on the exact head.
- Risks: an Admin locking every Admin out of the matrix or the audit view (guarded, see L1, with a transaction-level re-check that reads the result of the edits before commit); a matrix edit that widens access (Admin only, reason, audit, `?` and locked cells refused, see L2); a race between two Admin edits (unique key gives `CONFLICT`, and `FOR UPDATE` on the user row for the flag); the matrix read exposing nothing beyond ids, decisions and scope kinds (no personal data).
- Effort: M. One PR. If the diff is too large to review, Code stops after T4 and proposes two PRs (rules and flag first; matrix routes and docs second); no stacked PRs.

### Leo decides

- **L1. What counts as a lock-out.** A matrix edit is refused if, after it, the active Admin role would not be allowed all of: PERM-118 (edit the matrix), PERM-117 (set FLAG-001) and PERM-113 (view the audit log), each with scope `all`. Sign-in has no PERM id (public by nature) so it cannot be removed. Recommended (A): protect exactly those three Admin cells (an edit that sets any of them to deny, or to a narrower scope, is refused with `BLOCKED_BY_RULE`). Option B: protect only PERM-118 and PERM-117. Option C: also protect PERM-114 (Admin edit, delete, restore, and, since FS-26, backups). The request says "the admin PERM ids needed to sign in and recover"; A is the smallest set that lets an Admin recover any other mistake and still see what happened. "At least one active System Admin" is also checked: the guard evaluates the matrix for the Admin role, and an active Admin user must exist (a deactivation of the last Admin belongs to FS-21 and reuses this rule).
- **L2. Locked cells and `?` cells.** Recommended (A): refuse any edit of (i) the three Admin cells in L1, (ii) PERM-117 and PERM-118 for every non-Admin role (they stay deny: FLAG-001 is Admin only, D037, and D094 (a) makes the matrix Admin only), and (iii) any cell whose approved source is `?` in PERMISSIONS (D094 (b): DENY until a later decision, so the matrix editor does not open it; a later decision changes the seed through a slice). Option B: allow Admin to edit a `?` cell (an Admin allow is then a recorded Admin decision with a reason; D094 (b) is read as "default" not "forbidden"). B moves a Leo decision to Admin, so A is recommended. If A, the build lists the `?` cells from the matrix data file `packages/shared/src/permission-matrix.ts` (its `refine` and `?` tokens); no new data is invented.
- **L3. Initial FLAG-001 holder.** No holder exists today, and the request says at least one holder always exists. Recommended (A): the rule only refuses clearing the last holder, and an empty start is allowed (Admin sets the first holder through this route; the EXECom screens are later). Option B: block clearing and also require one holder before the first import verify; that is FS-31 work and is only noted in PLAN section 15.
- **Other points (no decision needed):** the flag history is the audit row plus `row_version` (ENT-024 lists "F" history; field history rows for users are not built before FS-21 and need no schema change here); a request that edits the cell of an unknown PERM id or role answers `VALIDATION`; the reason is 5 to 500 characters, the same bounds as `admin.edit`; the matrix read is a read, so it is not audited (`AUDIT.VIEWED` is for the audit log only).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-22`, on branch `claude/fs-22`.

1. **T1 Pure rules (item 4).** `packages/shared/src/matrix-admin-rules.ts`, `matrix-admin-rules.test.ts`, export in `index.ts`. Check: unit tests for last-holder (zero, one, two holders; clearing an unflagged user), lock-out (each of the three cells, a narrower scope, a non-Admin cell untouched), locked and `?` cells, shape errors (empty edits, eleven edits, duplicate cell, unknown PERM id, unknown role, unknown scope, empty reason); `npm run lint:layers` exits 0.
2. **T2 Repository and service (items 1, 3).** `apps/api/src/authz/matrix-admin.repository.ts` (the only SQL: read cells in force, insert a superseding row, count active holders, set the flag with `row_version`), `matrix-admin.service.ts`, `execom-flag.service.ts`; audit written through the existing audit writer in the same transaction. Check: integration tests: set and clear flag with audit and `row_version`, stale version `CONFLICT`, last-holder refusal, deactivated user refusal, edit inserts a superseding row and keeps the old one, same-tick duplicate gives `CONFLICT`, an edit that fails mid-batch rolls back every cell and its audit row.
3. **T3 Controllers and PERM wiring (items 2, 3, 5).** `apps/api/src/authz/matrix-admin.controller.ts` and `apps/api/src/admin/execom-flag.controller.ts` (or one controller; the build picks the existing admin module folder), registered in the existing modules; `apps/api/src/authz/perm-registry.spec.ts`. Check: per-role endpoint tests (Admin allowed; officer, supervisor, manager, senior, a delegated role and no session refused; `req.authScopeKind` must be `all`); the PERM registry test lists the three routes with PERM-117 and PERM-118; no new public route; the actor comes from the session, never from the body.
4. **T4 Effect on the next request and delegation (items 1, 3).** `apps/api/src/authz/matrix-admin.int.spec.ts`. Check: an edit that allows a role a route is honoured by the next request and a revoke is honoured by the next request (AR-08); a delegated Senior role cannot call the routes; FLAG-001 is refused by the delegation route and absent from effective-role data.
5. **T5 Docs and status (item 7).** PLAN section 15 and the FS-22 row, PROJECT-STATE (row, paragraph, "Recently merged", "Next slices"), CHANGELOG, API-CONTRACT rows (`admin.user.execom_flag`, `admin.matrix.read`, `admin.matrix.edit`, audit events). Check: `npm test` passes; docs checks pass; the FS-22 row says Done with the PR number.

Model plan: build sonnet; review opus (high risk); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `matrix-admin-rules.test.ts` (items 4 and 1 to 3 rules).
- Integration (`apps/api`, CI Postgres, `npm run test:db`): flag set, clear, last-holder refusal, stale version, deactivated user; matrix read from the database; matrix edit with reason and audit (old and new values), insert-only history, lock-out refusal, locked and `?` cell refusal, rollback proof; effect on the next request; Admin allowed, every other role and a delegated role denied; PERM registry test; delegation still refuses FLAG-001.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-22`; merge method: merge commit (not squash); conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, then the owner proxy audit and the merge under Rules v2 (Leo's option B, 2026-12-21). Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-22`, for example `FS-22 T1: matrix admin and EXECom flag rules (D094, D037)`.

Risk: high
CI required: yes
Files in scope: apps/api/src/authz/, apps/api/src/admin/, apps/api/src/app.module.ts, packages/shared/src/, docs/plan-fs-22.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. Flag set and clear, Admin only, reason, audit in the same transaction, last-holder refusal through existing error mapping, FLAG-001 absent from delegation and effective roles | T1, T2, T3, T4, L3 |
| 2. Matrix read route from the database | T2, T3 |
| 3. Matrix edit: reason, audit old and new, next request, last-Admin guard, `?` and PERM-118 and PERM-034 as in D094, insert-only reuse, no schema change | T1, T2, T3, T4, L1, L2 |
| 4. Pure rules in packages/shared with unit tests | T1 |
| 5. Existing PERM ids, no new id, no new public route, no new dependency, no error mapping change | T3 |
| 6. Unit and integration tests (flag, last holder, read, edit, reason, audit, lock-out, next request, non-Admin and delegated denied) | T1 to T4, Tests |
| 7. Status documents | T5 |
| Acceptance (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `check:deps`, `lint:layers`, `npm ls --all`, no 100755, CI green, `FS-22` commits) | all tasks, Tests, Merge plan |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| Postgres 16 in CI | READY | `ci.yml` service `postgres:16`, `TEST_DATABASE_URL` | |
| `role_permissions` insert-only with `supersedes_id` | READY | migration `0008` | no schema change planned |
| `users.execom_officer` and `row_version` | READY | migration `0007` | no schema change planned |
| Secrets, accounts, hosting, external APIs, costs | NOT REQUIRED | API only, no screen | |

Owner checklist: answer L1 to L3 (or reply `APPROVED` to take every recommended option).

APPROVED by lheiiyy on 2026-12-21 (L1, L2, L3 option A)

## Status

Built T1 to T4; T5 docs in this commit. `npm test`, `npm run test:db`, lint, typecheck, `check:deps`, `lint:layers` and `npm ls --all` exit 0 (run by the build subagent). Deviations are listed in PROJECT-STATE.
