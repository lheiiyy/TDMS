# Plan: fs-23

Issue #179. Task ID for commits: `FS-23` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-23, which also carries rows 6-001 and 6-002), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK at approval time (CLAUDE.md, Batch approval); where Leo replies only `APPROVED`, the recommended option applies. Status documents: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/PLAN.md` §15 when an open item closes or opens, and `docs/PERMISSIONS.md` (AMB-16); no new status file. Repository identity: `lheiiyy/tdms`, confirmed by Code before any change; if it differs, STOP. Code starts from updated `main`.

## Goal

- Problem: the audit log (FS-08) is written but cannot be read, and an Admin cannot correct a record with a reason. FS-24 (recycle bin) and the month-close slice depend on both.
- Users: Admin (PERM-113 Y, PERM-114 Y) and Senior Training Manager (PERM-113 view only, including Admin actions, PERMISSIONS §7.9). Every other role is denied (fail closed, FS-18 matrix).
- Scope (request items 1 to 5): (1) `GET /api/v1/audit` with cursor paging and filters, PERM-113, and each read writes an `AUDIT.VIEWED` audit row; (2) `POST /api/v1/admin/edit` (`admin.edit`), PERM-114: reason required, old and new values stored, `row_version` plus 1, audit row `ADMIN.EDITED` in the same transaction; (3) AMB-16 as decided by Leo (2026-12-17/18): a correction to a record inside a closed month needs a reason and is recorded in the next open month (RULE-145), the closed month's stored results stay unchanged; FS-23 builds the reason rule and a guard port that the month-close slice will fill, and does not build month close; (4) unit tests in `packages/shared`, integration tests for both endpoints; (5) status documents and AMB-16 marked decided in `docs/PERMISSIONS.md`.
- Out of scope: month close, snapshots and reopen (PH-15), recycle bin, `admin.delete`, `admin.restore`, `admin.purge` (FS-24), `history.get`, the archive table, any web screen, any new dependency, any deploy.
- Success: every request item has a named passing test (section Tests); every acceptance command exits 0; CI green on the exact head.
- Risks: a read of the audit log that leaks beyond Admin and Senior (mitigated: PERM-113 only, generated matrix test already covers the cell, plus an endpoint test per role); an Admin edit that bypasses the owning entity's validation (mitigated: the registry runs the owning schema, see L2); a closed-month guard that silently allows (mitigated: the port is mandatory and its default is wired in the module, with a test that a "closed" answer without a reason fails and that the old values are kept); a change to an existing route's behaviour (none planned).
- Effort: M, one PR (no split).

### Points that need Leo's separate OK (Leo decides)

- **L1. Where the AMB-16 note is stored (no schema change).** `audit_log` (ENT-117) has no column for a "recorded in month". Recommended: no migration. For a correction inside a closed month the `ADMIN.EDITED` row keeps `old_value` and `new_value` as the plain old and new field values, and `reason` holds the written reason; the next open month is recorded in the audit row `new_value` under the reserved key `_recorded_in_month` (a `yyyy-mm` string), which the month-close slice reads for RULE-145. Alternative: a new nullable column on `audit_log` or a new table; that is a schema change beyond DATA-MODEL, so Code would stop (BLOCKED) unless Leo approves it here.
- **L2. Which entities `admin.edit` can change in this slice.** Recommended: FS-23 ships the endpoint, the entity registry (`AdminEditable` port: entity name, owning-schema validator, load, save with `row_version`) and the closed-month guard, and registers no production entity; the specs use a test-only entity. Each owning slice registers its entity through its own service later (DATA-MODEL §13: "through the owning service only"), so no other module changes in FS-23. A request for an entity that is not registered answers `VALIDATION` on the `entity` field. Alternative: also register the six master-data entities (brands, regions, positions, stations, programs, locations) through their existing services now; that is a cross-module change and needs this OK.
- **L3. Request shape.** Recommended, following API-CONTRACT §6.5 (top-level `reason`) and §8.15: `POST /api/v1/admin/edit` with body `{entity, id, row_version, changes, reason}`; a stale `row_version` answers `CONFLICT` with `current`; an empty or blank `reason` answers `VALIDATION`. Audit list: `GET /api/v1/audit` with query `cursor`, `limit` (default 50, maximum 50), and filters `user_id`, `entity`, `record_id`, `action`, `from`, `to` (UTC timestamps), newest first with the audit id as the tiebreak; an unknown filter key answers `VALIDATION` (API-CONTRACT §6.1). Alternative: a different path or filter set, named by Leo.
- **L4. "Current + archive" (API-CONTRACT §8.15).** The yearly archive is not built (ENT-117 says "archive past ~50,000 rows"); `audit.list` here reads the live table only, and the archive read is recorded as an open item in PLAN §15. Recommended as written; no alternative planned.
- **L5. No new PERM id, no new public route, no new dependency.** Both routes use PERM-113 and PERM-114 as they stand in PERMISSIONS Appendix A. If Code finds it needs one, it stops: BLOCKED.

### Architecture (short)

`AuditController` (`@Perm('PERM-113')`) -> `AuditViewService` -> `AuditRepository` (read only, cursor on `(created_at desc, id desc)`); in the same transaction the service writes one `AUDIT.VIEWED` row (filters used, count returned, no row contents) through `AuditWriter`. `AdminEditController` (`@Perm('PERM-114')`) -> `AdminEditService` -> pure rules in `packages/shared` (`admin-edit-rules`: reason required and trimmed, changes object not empty, only fields the owning validator allows, old and new value diff, closed-month decision) -> `AdminEditRegistry` entity port -> repository save; the audit row `ADMIN.EDITED` is written in the same transaction. The closed-month guard is a port `ClosedMonthPort.isClosed(date)` and `nextOpenMonth(date)`; FS-23 wires a default that answers "no month is closed" (no close exists yet) and the specs use a fake that answers closed. Rules do no I/O and do not read the clock; the clock comes from the existing Clock adapter. `AuditWriter` gets `ADMIN.EDITED` added to `SENSITIVE_ACTIONS` so a missing reason is refused at the writer too.

## Tasks

All tasks: agent Code, in this order, one commit each, on branch `claude/fs-23`.

1. **T1 Pure rules (request items 2, 3, 4).** `packages/shared/src/admin-edit-rules.ts` and `admin-edit-rules.test.ts`: reason required, diff of old and new, closed-month decision (`closed` plus reason becomes allowed with `recorded_in_month`; `closed` without reason is refused; not closed is a normal edit), audit cursor encode and decode with refusal of a malformed cursor. Export from `packages/shared/src/index.ts`. Check: unit tests pass; `npm run lint:layers` exits 0 (no I/O, no clock in shared).
2. **T2 Audit viewer (request item 1).** `apps/api/src/audit/` (`audit.controller.ts`, `audit-view.service.ts`, `audit.repository.ts`, `audit.module.ts`), `apps/api/src/app.module.ts` (register the module). `GET /api/v1/audit`, `@Perm('PERM-113')`, cursor paging, the L3 filters, `AUDIT.VIEWED` row in the same transaction, envelope `meta.page` as API-CONTRACT §6.1. Check: the PERM registry test (`perm-registry.spec.ts`) passes with the new route; integration tests in T4.
3. **T3 admin.edit and AMB-16 hook (request items 2 and 3).** `apps/api/src/admin/` (`admin-edit.controller.ts`, `admin-edit.service.ts`, `admin-edit.registry.ts`, `closed-month.port.ts`, `admin.module.ts`), `apps/api/src/database/audit.writer.ts` (add `ADMIN.EDITED` to `SENSITIVE_ACTIONS`), `apps/api/src/app.module.ts`. `POST /api/v1/admin/edit`, `@Perm('PERM-114')`, reason required, old and new stored, `row_version` plus 1, `CONFLICT` on stale version, audit row in the same transaction; the closed-month path per L1 and the guard port. Check: integration tests in T4; the writer unit test shows `ADMIN.EDITED` without reason is refused.
4. **T4 Tests (request item 4).** `apps/api/src/audit/audit.int.spec.ts` and `apps/api/src/admin/admin-edit.int.spec.ts` (run under `npm run test:db`): audit list for Admin and Senior returns rows, other roles get `FORBIDDEN` (and a denied-attempt row), cursor pages give no gap or duplicate, each filter narrows, unknown filter is `VALIDATION`, every read writes one `AUDIT.VIEWED` row; admin.edit with reason stores old and new and bumps the version, no reason is `VALIDATION` and nothing changes, stale version is `CONFLICT`, a failure rolls back both the change and the audit row, a role in the body is ignored; AMB-16: with the fake "closed" port a reason is required, the correction is stored with `_recorded_in_month` of the next open month, and the closed month's stored data row is unchanged. Check: all pass locally and in CI.
5. **T5 Status documents (request item 5).** `docs/PERMISSIONS.md` (AMB-16 marked decided, the "Not blockers" line and §11 row), `docs/PROJECT-STATE.md` (FS-23 row in the Slice status table, its paragraph, "Recently merged" and "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` §15 (archive read and entity registrations as open items), `docs/API-CONTRACT.md` §8.15 (one line each: filters, request shape per L3), this plan's status line. Check: `npm run check:docs` style tests in `npm test` pass; `git diff --stat` shows only files in scope.

Model plan: build sonnet; review opus (risk high, permissions and audit); fix sonnet, opus on a second attempt

Request items to tasks (D083, N = 5): item 1 -> T2; item 2 -> T1 and T3; item 3 -> T1, T3 and T4; item 4 -> T1 and T4; item 5 -> T5. The acceptance line (commands, mode 100755, `FS-23` commits, CI green) is checked in every task and at the end.

## Tests

- Tooling: Jest (existing `apps/api` unit and `*.int.spec.ts` configs), the `packages/shared` test runner, PostgreSQL 16 from `TEST_DATABASE_URL` (CI service or `docker-compose.yml`).
- Unit: `admin-edit-rules.test.ts` (reason, diff, closed-month decision, cursor), `audit.writer.spec.ts` (`ADMIN.EDITED` needs a reason).
- Integration (`npm run test:db`): the two specs in T4; `perm-registry.spec.ts` and the generated matrix test keep passing unchanged.
- "Tests pass" means: `npm ci`, lint, typecheck, `npm run lint:layers`, `npm run check:deps`, `npm ls --all`, `npm test` and `npm run test:db` all exit 0 locally and in CI on the exact head; no test skipped; no file mode 100755 added; every commit starts with `FS-23`.
- Cannot run in a cloud session without Postgres: `npm run test:db` needs `TEST_DATABASE_URL`; if the session has no database, Code reports it UNVERIFIED locally and CI is the evidence.

## Merge plan

- Branch: `claude/fs-23`, from updated `main`; one PR (no split, no stacked PRs).
- Merge method: merge commit (not squash); delete the branch after the merge.
- Merge conditions: the Lead's `VERDICT: APPROVED` on the exact head with `Request check: 5 of 5 items done`; Code's phase 2 result with `Plan check: 5 of 5 request items covered`; CI green on the exact head; Opus review; the owner proxy audit `PASS` or `FIX` resolved (D083 item 4); then Leo taps Merge himself (D084, Risk: high). The builder never merges this PR.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/api/src/audit/, apps/api/src/admin/, apps/api/src/app.module.ts, apps/api/src/database/audit.writer.ts, apps/api/src/database/audit.writer.spec.ts, packages/shared/src/, docs/plan-fs-23.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/PERMISSIONS.md, docs/API-CONTRACT.md

Commits: `FS-23 T1: ...` to `FS-23 T5: ...`; the plan commit is `FS-23 Plan: fs-23 (awaiting approval)`.

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| FS-18 authorization core and PERM-113, PERM-114 in the matrix | READY | merged; `packages/shared/src/permission-matrix.ts` lists both |
| FS-08 `audit_log` table and `AuditWriter` | READY | `db/migrations/0001`, `apps/api/src/database/audit.writer.ts` |
| AMB-16 decision | READY | Leo, 2026-12-17/18, in the issue |
| Month close (`month_closes`) | NOT REQUIRED | not built; guard port only (L1) |
| Database for `npm run test:db` in the cloud session | UNVERIFIED | CI Postgres service is the evidence |
| New dependency, secret, migration, hosting | NOT REQUIRED | none planned (L5) |

Owner checklist: reply `APPROVED` (recommended options for L1 to L5 apply) or name a different option; at the end read the proxy audit and tap Merge.

APPROVED by Leo on 2026-12-18 (recommended options L1 to L5; relayed by his delegate on issue #179).

## Status

- T1 to T5 done on branch `claude/fs-23`. Tests: `packages/shared` 201 pass; `apps/api` `npm run test:db` 53 suites, 848 tests pass against a local PostgreSQL 16; CI on the exact head is the evidence for the rest.
- Decisions: L1 note in `new_value._recorded_in_month`; L2 no production entity registered; L3 request and filter shape as planned; L4 live table only; L5 no new PERM id, public route or dependency.
- Known limitation: BLOCKED_BY_RULE has no HTTP status mapping in `all-exceptions.filter.ts` (outside scope), noted in PROJECT-STATE.
