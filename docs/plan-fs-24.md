# Plan: fs-24

Issue #181. Task ID for commits: `FS-24` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-24, which carries rows 6-003 and 6-004), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK at approval time (CLAUDE.md, Batch approval); where Leo replies only `APPROVED`, the recommended option applies. Status documents: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` §15; no new status file. Repository identity: `lheiiyy/tdms`, confirmed by Code before any change; if it differs, STOP. Code starts from updated `main`.

Recorded decisions (Leo, 2026-12-18, on issue #181): ISS-P1-16 is decided (the queue is its own table `reassignment_queue`, ENT-115, prefix `RAQ-`); CD-25 is deferred (no purge, `admin.purge` is not built; it becomes an open item in PLAN §15).

## Goal

- Problem: an Admin cannot delete a record safely or undo it, and a person's deactivation (D042, WF-013) has nowhere to send their open items. FS-36 (deactivation workflows) and every owning module depend on both.
- Users: Admin (PERM-114: delete with reason, restore, list the Recycle bin). The queue is resolved by the role that PERM-116 allows (see L1).
- Scope (request items 1 to 7):
  1. Delete (`admin.delete`): Admin only, reason required (D021), allowed only when the record is unreferenced (reference check; a referenced record answers `409 BLOCKED_BY_RULE`); the full row snapshot goes to `recycle_bin` (ENT-116) in the same transaction as the delete and its `ADMIN.DELETED` audit row.
  2. Restore (`admin.restore`): Admin only; puts the row back from the snapshot; a clear error when it now conflicts (unique key, missing parent); `ADMIN.RESTORED` audit row with reason, same transaction.
  3. Deactivation hook registry: modules register what happens to a person's open items on deactivation; open items go to `reassignment_queue` with previous owner and reason (D042). Registry and queue only; no module hook beyond a test hook.
  4. Queue endpoints: list (cursor paging) and resolve (reassigned, or closed with a reason).
  5. Every route carries an existing PERM id (PERM-114 for the Recycle bin, PERM-116 for the queue); no new PERM id; audit rows in the same transaction.
  6. Tests: unit for the pure rules in `packages/shared`; integration for the endpoints and the registry (CI Postgres).
  7. Status documents in the same PR: FS-24 row in the Slice status table, a PROJECT-STATE paragraph, `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (purge deferred, other open items), ISS-P1-16 marked decided in the documents that list it.
- Out of scope: `admin.purge` and any purge policy (CD-25 deferred), any production module hook (each owning slice registers its own), registering production entities for delete (L2), the deactivation workflow itself (FS-36), web screens (FS-27), the audit viewer and `admin.edit` (FS-23, merged), any new dependency, any deploy.
- Success: every request item has a named passing test (section Tests); every acceptance command exits 0; CI green on the exact head.
- Risks: a delete that bypasses the reference check (mitigated: the registry port makes `isReferenced` mandatory and a test proves a referenced row is kept and answers 409); a restore that overwrites or duplicates a row (mitigated: restore runs the owner's insert and a unique or missing-parent failure rolls back the whole transaction and leaves the bin row unrestored); snapshot data loss (mitigated: snapshot is written before the delete in the same transaction, and a failed insert aborts the delete); a queue item left unowned (mitigated: enqueue is in the deactivation transaction, resolve needs a new assignee or a reason, the row is never deleted).
- Effort: L, one PR (no split). If the build shows the diff is too large for one review, Code stops and proposes a split after T3 (recycle bin) and T4 to T6 (queue); no stacked PRs.

### Points that need Leo's separate OK (Leo decides)

- **L1. Who resolves the queue (permission conflict).** The issue says "Admin only" for resolving queue items. PERM-116 (matrix and PERMISSIONS Appendix A) allows Supervisor, Manager and Senior Training Manager and denies Admin; WORKFLOWS WF-013 lists S, M, Sr with Admin "TBD". Using Admin would change the permission matrix, which needs your OK. Recommended (A): keep PERM-116 as it stands, so S, M and Sr list and resolve the queue, and Admin keeps the Recycle bin (PERM-114) only; no permission change. Alternative (B): set the Admin cell of PERM-116 to Y (a matrix and PERMISSIONS change, tested by the generated matrix test), so Admin also lists and resolves. Alternative (C): Admin only for the queue, with S, M and Sr denied (reverses the D042 "supervisor queue"). Reply `APPROVED` alone means A.
- **L2. Which entities `admin.delete` can delete.** Recommended: FS-24 ships the endpoint, the `AdminDeletable` registry port (entity name, load snapshot, `isReferenced`, delete, reinsert) and the engine; it registers no production entity, the specs use a test-only entity, and each owning slice registers its entity (DATA-MODEL §13, the same rule as FS-23 L2). An unregistered entity answers `VALIDATION` on `entity`. Alternative: also register the six master-data entities (brands, regions, positions, stations, programs, locations) with their existing reference-check ports now; that is a cross-module change and needs this OK.
- **L3. Snapshot larger than 50,000 characters.** ENT-116 says "larger goes to a file". Recommended: FS-24 refuses a snapshot over 50,000 characters with `VALIDATION` and the row is not deleted; the file spill is recorded as an open item in PLAN §15 (no registered entity is near that size). Alternative: spill to a FileStore file now (more build, a files-table link).
- **L4. Routes.** Recommended, following API-CONTRACT §8.15 and §8.10: `POST /api/v1/admin/delete {entity, id, row_version, reason}` and `POST /api/v1/admin/restore {recycle_id, reason}` (PERM-114); `GET /api/v1/recycle` (cursor, limit 1..50) and `GET /api/v1/recycle/:id` (PERM-114); `GET /api/v1/queue` (cursor, limit 1..50, filter `status`) and `POST /api/v1/queue/:id/reassign {row_version, new_assignee, remark?}` and `POST /api/v1/queue/:id/close {row_version, reason}` (PERM-116). The registry method for modules is `DeactivationHookRegistry.register(hook)`, called by a future FS-36 service as `enqueueForDeactivation(tx, person, cause)`. Alternative: other paths, named by Leo.
- **L5. No new PERM id, no new public route, no new dependency, no new error code or mapping.** A referenced delete uses `BLOCKED_BY_RULE`, a restore conflict uses `CONFLICT`, a missing reason `VALIDATION`, all as already mapped. If Code finds it needs one, it stops: BLOCKED.

### Architecture (short)

Migration `0018_recycle_bin_reassignment_queue` (plain SQL with a `.down.sql`; schema authority DATA-MODEL ENT-115 and ENT-116 only): `recycle_bin` (`id` `RCB-`, `table_name`, `record_id`, `snapshot` jsonb with a 50,000-character check, `reason` not empty, `deleted_by`, `deleted_at`, `restored_by`, `restored_at`; a partial unique index so a record has at most one unrestored bin row; no update or delete path except setting the restored columns) and `reassignment_queue` (`id` `RAQ-`, `source_type`, `source_id`, `previous_owner`, `reason`, `status` Queued, Reassigned or Closed, `resolved_by`, `resolved_at`, `resolution`, `remark`, `row_version`, `created_at`; unique on open `(source_type, source_id)`; history S through `status_history`; no delete). The prefixes `RAQ` and `RCB` are already in `id_counters` (0005) and `packages/shared/src/ids.ts`. Layers: controllers (`@Perm`) -> `RecycleService` and `QueueService` -> pure rules in `packages/shared` (`recycle-rules`: reason required and trimmed, snapshot size and serialisation, restore-conflict classification; `queue-rules`: allowed transitions Queued to Reassigned or Closed, close needs a reason, reassign needs a new assignee, cursor reuse) -> registry ports (`AdminDeletableRegistry`, `DeactivationHookRegistry`) -> repositories (the only code that touches the database). Rules do no I/O and do not read the clock. `ADMIN.DELETED` and `ADMIN.RESTORED` join `SENSITIVE_ACTIONS` in `AuditWriter`; `QUEUE.REASSIGNED` and `QUEUE.CLOSED` are audit actions (the close reason is stored as the audit reason). Every write (delete, restore, enqueue, resolve) runs in one `UnitOfWork` with its audit row.

## Tasks

All tasks: agent Code, in this order, one commit each, on branch `claude/fs-24`.

1. **T1 Pure rules (items 1, 2, 4, 6).** `packages/shared/src/recycle-rules.ts`, `queue-rules.ts` and their tests; export from `packages/shared/src/index.ts`. Check: unit tests pass; `npm run lint:layers` exits 0.
2. **T2 Migration (items 1 to 4).** `db/migrations/0018_recycle_bin_reassignment_queue.up.sql` and `.down.sql`, `db/migrations/README.md` if it lists migrations, and the schema-lint spec updated for the two tables. Check: `npm run test:db` migrate up, down and up again; the schema-lint spec passes.
3. **T3 Recycle bin (items 1, 2, 5).** `apps/api/src/recycle/` (`admin-delete.registry.ts`, `recycle.repository.ts`, `recycle.service.ts`, `recycle.controller.ts`, `recycle.module.ts`), `apps/api/src/app.module.ts`, `apps/api/src/database/audit.writer.ts` and its spec (the two actions become sensitive). Routes per L4, `@Perm('PERM-114')`. Check: integration tests in T5; PERM registry spec passes with the new routes.
4. **T4 Hook registry and queue (items 3, 4, 5).** `apps/api/src/queue/` (`deactivation-hook.registry.ts`, `queue.repository.ts`, `queue.service.ts`, `queue.controller.ts`, `queue.module.ts`), `apps/api/src/app.module.ts`. Routes per L4, `@Perm('PERM-116')`, resolve writes the `status_history` row and the audit row in the same transaction; the registry holds the modules' reassign and close handlers and enqueues open items with previous owner and reason; a test hook only. Check: integration tests in T5.
5. **T5 Integration tests (items 1 to 6).** `apps/api/src/recycle/recycle.int.spec.ts` and `apps/api/src/queue/queue.int.spec.ts` (run under `npm run test:db`): delete with reason moves the full snapshot and removes the row in one transaction; no reason is `VALIDATION` and nothing changes; a referenced row answers `409 BLOCKED_BY_RULE` and is kept; an unregistered entity is `VALIDATION`; restore puts the row back, a unique-key or missing-parent conflict gives `CONFLICT` and leaves the bin row unrestored; a second restore is refused; a failed audit write rolls back the whole delete; a non-Admin gets `FORBIDDEN` (and the denied-attempt row) on every PERM-114 route; the queue: enqueue through the registry writes items with previous owner and reason, list pages with no gap or duplicate, reassign and close (reason required) write status history and audit rows, a second resolve is `CONFLICT`, a role not allowed by PERM-116 gets `FORBIDDEN`. Check: all pass locally and in CI.
6. **T6 Status documents (item 7).** `docs/PROJECT-STATE.md` (FS-24 row, paragraph, "Recently merged", "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (purge deferred under CD-25, the file spill of L3, entity registrations, module hooks), `docs/DATA-MODEL.md` (ENT-115 decided: table), `docs/ISSUE-REGISTER.md`, `docs/ROADMAP.md`, `docs/WORKFLOWS.md` (WF-013 table note) and `docs/CONFIGURATION.md` (CD-25 deferred) where ISS-P1-16 or CD-25 are listed, `docs/API-CONTRACT.md` §8.15 and §8.10 (request shapes of L4, `admin.purge` not built), `docs/PERMISSIONS.md` only if L1 is B or C, this plan's status line. Check: the docs checks in `npm test` pass; `git diff --stat` shows only files in scope.

Model plan: build sonnet; review opus (risk high: migration, permissions, audit); fix sonnet, opus on a second attempt

Request items to tasks (D083, N = 7): item 1 -> T1, T2, T3; item 2 -> T1, T2, T3; item 3 -> T2, T4; item 4 -> T1, T2, T4; item 5 -> T3, T4; item 6 -> T1, T5; item 7 -> T6. The acceptance line (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all`, no file mode 100755 added, CI green on the exact head, every commit starts with `FS-24`) is checked in every task and at the end.

## Tests

- Tooling: Jest (existing `apps/api` unit and `*.int.spec.ts` configs), the `packages/shared` test runner, PostgreSQL 16 from `TEST_DATABASE_URL` (CI service or `docker-compose.yml`).
- Unit: `recycle-rules.test.ts`, `queue-rules.test.ts`, `audit.writer.spec.ts` (the new sensitive actions need a reason).
- Integration (`npm run test:db`): the two specs in T5 and the schema-lint spec; `perm-registry.spec.ts` and the generated matrix test keep passing unchanged (L1 B or C changes one matrix cell and its expected value).
- "Tests pass" means: the acceptance commands all exit 0 locally and in CI on the exact head; no test skipped.
- Cannot run in a cloud session without Postgres: `npm run test:db` needs `TEST_DATABASE_URL`; if the session has no database, Code reports it UNVERIFIED locally and CI is the evidence.

## Merge plan

- Branch: `claude/fs-24`, from updated `main`; one PR (no split, no stacked PRs unless Code stops and re-plans after T3).
- Merge method: merge commit (not squash); delete the branch after the merge.
- Merge conditions: the Lead's `VERDICT: APPROVED` on the exact head with `Request check: 7 of 7 items done`; Code's phase 2 result with `Plan check: 7 of 7 request items covered`; CI green on the exact head; Opus review; the owner proxy audit `PASS` or `FIX` resolved (D083 item 4); then Leo taps Merge himself (D084, Risk: high). The builder never merges this PR.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/api/src/recycle/, apps/api/src/queue/, apps/api/src/app.module.ts, apps/api/src/database/audit.writer.ts, apps/api/src/database/audit.writer.spec.ts, apps/api/src/database/schema-lint.int.spec.ts, db/migrations/, packages/shared/src/, docs/plan-fs-24.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/DATA-MODEL.md, docs/ISSUE-REGISTER.md, docs/ROADMAP.md, docs/WORKFLOWS.md, docs/CONFIGURATION.md, docs/API-CONTRACT.md, docs/PERMISSIONS.md

Commits: `FS-24 T1: ...` to `FS-24 T6: ...`; the plan commit is `FS-24 Plan: fs-24 (awaiting approval)`.

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| FS-23 (audit viewer, admin.edit) merged | READY | PR #180 merged on `main` |
| FS-08 `AuditWriter`, `UnitOfWork`, `status_history` | READY | `apps/api/src/database/`, migrations 0001 and 0002 |
| Id prefixes `RAQ` and `RCB` | READY | `packages/shared/src/ids.ts`, `0005_id_counters.up.sql` |
| PERM-114 and PERM-116 in the matrix | READY | `packages/shared/src/permission-matrix.ts` (PERM-116 denies Admin: see L1) |
| ISS-P1-16 and CD-25 decisions | READY | Leo, 2026-12-18, in the issue |
| Production entities and module hooks | NOT REQUIRED | registry and test entity only (L2) |
| Database for `npm run test:db` in the cloud session | UNVERIFIED | CI Postgres service is the evidence |
| New dependency, secret, hosting, new PERM id | NOT REQUIRED | none planned (L5) |

Owner checklist: reply `APPROVED` (recommended options L1 to L5 apply) or name a different option, mainly L1; at the end read the proxy audit and tap Merge.

APPROVED by Leo on 2026-12-18

## Status

Built T1 to T6 on `claude/fs-24`. Decisions: L1 option A; L2 to L5 as recommended; scope change approved by Leo (CONTINUE: A, 2026-12-18): `BLOCKED_BY_RULE: 409` in `apps/api/src/observability/all-exceptions.filter.ts` and its spec in `conflict-envelope.spec.ts`. Local tests (Postgres 16): `npm test` pass, `npm run test:db` 55 suites and 886 tests pass; lint and typecheck clean.

Round 2 deviations (listed after the Lead's verdict on head 6534d69): (1) `tools/migrate.int.test.mjs` (4 lines, lists 0018) is outside `Files in scope`. (2) Schema beyond ENT-115, approved by Leo on issue #181 (2026-12-18): `reassignment_queue` holds `new_assignee`, and carries the full MUT profile (`created_by`, `updated_at`, `updated_by`, `is_active` added in migration 0018; `created_by` is null for a system-made row). (3) `recycle_bin` gets a database trigger (`recycle_bin_guard`): no DELETE, no TRUNCATE, UPDATE only for the one-time `restored_by` and `restored_at`; the 50,000 character CHECK is dropped so the service is the single measure (compact JSON), with a boundary test.
