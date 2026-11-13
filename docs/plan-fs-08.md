# Plan: fs-08

Issue #59. Task ID for commits: `FS-08` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-08), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice), and it also gives the schema OK for the tables below. Workflow: /plan, then /execute-plan.

## Goal

- Problem: every later module needs the same platform tables (settings, lookups, holidays, files, jobs, error log, audit, history) and a way to write audit and history rows inside the same transaction as the change. Without them, each module would invent its own.
- Scope: plain SQL migrations in `db/migrations` for the 10 tables below; the writers for `audit_log`, `status_history`, `record_history` and `error_log` (the generic writers every service will call); a database-level block on UPDATE and DELETE for the three append-only tables; a schema lint test; DATA-MODEL §2 widths (item 6 of the request).
- Out of scope: business tables of later phases, users and authentication (FS-14), `id_counters` and ID allocation (FS-09), services and repositories for settings, lookups, holidays, files and jobs (FS-09, FS-10, FS-13), `apps/web`, `apps/api/prisma/schema.prisma` regeneration (FS-09), deploy, any new dependency, any real data.
- Success metrics: the six acceptance items of the request pass; migrations run up from empty and are idempotent on re-run; `npm test`, `npm run test:db`, lint, typecheck and `lint:layers` exit 0.
- Risks: see "Decisions that need Leo's OK" (three columns sets are not in DATA-MODEL; `users` does not exist yet).
- Effort: L, five PRs.

### Tables this slice creates (for Leo's schema OK)

| Table | Class | Purpose in plain words |
| --- | --- | --- |
| `settings` | VER | Every business setting as versioned rows. A change inserts a new row with an `effective_from` date; old rows are never touched. |
| `lookups` | MUT | The dropdown lists (visit purpose, employee status, location type and so on). Admin can add values; system values cannot be disabled. |
| `holidays` | MUT | The holiday calendar used to count working days. |
| `files` | MUT | One row per uploaded file: what record owns it, kind, type, size, checksum. Only the metadata; the file itself is stored by the FileStore later. |
| `jobs` | APP-like (status changes allowed) | The background job queue: type, key (to avoid duplicates), status Pending/Running/Done/Failed, attempts, cursor. |
| `job_schedule` | MUT | The list of recurring jobs (backup, digest, expiry scan) and when each is next due. |
| `error_log` | APP | Every failed request or failed job with its request id, error code and a short payload. No personal data, no passwords or tokens. |
| `audit_log` | APP, locked | Every authenticated action (who, what, when, old and new values). Cannot be updated or deleted, enforced by the database. |
| `status_history` | APP, locked | One row per status change of any record (from, to, effective date, remark, user). Cannot be updated or deleted. |
| `record_history` | APP, locked | Old and new value per changed field, for the tables marked F in DATA-MODEL. Cannot be updated or deleted. |

(`_meta` already exists from the migration runner; `id_counters` is FS-09.)

### Decisions that need Leo's OK (schema OK on this issue)

1. DATA-MODEL gives field lists for `settings`, `lookups`, `holidays`, `files`, `audit_log` and the two history stores, but **no field list for `jobs`, `job_schedule` and `error_log`** (PLAN §3 and ARCHITECTURE §10 name them only). This plan proposes: `jobs` (id, type, dedupe_key, payload, status, attempts, max_attempts, run_after, cursor, last_error, created_at, updated_at, row_version), `job_schedule` (id, job_type, cadence, next_run_at, last_run_at, is_active, row_version, audit columns) and `error_log` (the approved union, issue #59: id, created_at, request_id, environment, method, route, http_status, code, error_class, message, stack, duration_ms, user_id nullable, entity_ref nullable, payload; `message` only from the app's own typed errors, at most 500 characters, otherwise null; `stack` frames only, at most 20 frames and 2,000 characters). Leo confirms or changes these. Privacy of `error_log`: `payload` is an allow-list of the AppError details (`code`, `rule_id`, field names with their field codes, entity and record IDs, `row_version`; every other key is dropped, and a CONFLICT `current` record leaves only its `row_version`), then passed through the FS-05 `redact()` function as a second guard; it never holds a request or response body; `route` is the path without its query string (same rule as FS-05). A test seeds a password, a token and a mobile field in a failing request and proves none of them reaches `error_log.payload`.
2. `users` is built in FS-14, so `created_by`, `updated_by`, `set_by` and `user_id` are plain text columns without a foreign key now. FS-14 adds the foreign keys by migration. The lint test lists these columns as "pending FK" so none is forgotten.
3. IDs: `id` is a text primary key with a CHECK that the value matches the FS-07 registry format for the table's prefix. Writers take the id from the caller; allocation is FS-09.
   Exception (Leo, issue #59): `error_log.id` is a `bigint generated always as identity` key, not a registry ID; the PR 5 schema lint lists `error_log` as a named exception.
4. "Writers" in this slice means the generic ones (audit, history, error_log). Writers for settings, lookups, holidays, files and jobs belong to the services of FS-10 and FS-13; FS-08 creates only their tables.
5. Timestamps are `timestamptz` (UTC), business dates are `date`, `row_version` is `integer not null default 1`, small JSON is `jsonb` with a CHECK of 50,000 characters (DATA-MODEL P10).
6. A request-failure row is written to `error_log` by the existing all-exceptions filter, with the request id from FS-05, only for 5xx, 401, 403 and 409 (Leo's proxy, issue #59, 2026-11-13); a 400, 404 or 422 gets no row and stays in the FS-05 structured log line. If the write itself fails, the structured log line is still written.

## Tasks

The slice is five PRs. After each PR Code stops until Leo taps Merge, then branches the next from updated `main` (no stacked PRs). Every PR is Risk: high (`db/migrations`). Each has Lead review at opus tier, Leo's proxy audit (`PASS` or `FIX`) and Leo's own Merge tap. Each PR ships its own `down` migration (the rollback note) and one line in `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.

1. PR 1, audit and error foundation (Code): migration `0001` creates `audit_log` and `error_log` plus the trigger that rejects UPDATE, DELETE and TRUNCATE on `audit_log`; AuditWriter and ErrorLogWriter in `apps/api/src/database/`; the all-exceptions filter also writes `error_log`. Check: from-empty up, re-run (no-op) and down all pass; a redaction test shows a seeded password, token and mobile field never reach `error_log.payload` (route has no query string); tests prove UPDATE and DELETE on `audit_log` fail; a test writes a business row and its audit row in one transaction and a forced failure rolls back both; a test makes a request fail and finds its `error_log` row with the same request id.
2. PR 2, history tables (Code): migration `0002` creates `status_history` and `record_history` with the same lock; HistoryWriter in `apps/api/src/database/`. Check: UPDATE and DELETE rejected on both; a status change writes its history row in the same transaction (rollback test).
3. PR 3, settings, lookups, holidays (Code): migration `0003`; MUT columns and `row_version` on `lookups` and `holidays`, VER columns on `settings`. Check: DDL test against DATA-MODEL ENT-001, 003, 004; insert-only rule on `settings` (supersedes chain); unique `(category, value)` on lookups.
4. PR 4, files and jobs (Code): migration `0004` creates `files`, `jobs`, `job_schedule`. Check: DDL test against ENT-005 and the proposed job fields; a unique index on `(type, dedupe_key)` for open jobs.
5. PR 5, schema lint and docs (Code): schema lint test in `apps/api/src/database/` reads the migrated database and checks that every table id prefix exists in the FS-07 registry, every foreign key points to an existing table, every MUT table has `row_version`, every append-only table has its lock trigger, and lists the "pending FK" columns. Copy the widths decided on #55 into DATA-MODEL §2 (item 6 only) and check the AUD (`AUD-000000`, 6 digits, 1,000,000 rows, yearly archive past about 50,000 rows) and DLG (`DLG-0000`, 4 digits, 9,999 delegations) volume note; report the result and, if a width is too small, stop and ask. Update the Open line in `docs/PROJECT-STATE.md`.

Commits: one per task, each starting `FS-08:`; the plan commit is `FS-08: plan (awaiting approval)`. Per D083, Code checks this plan against the request first and each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 DDL matches DATA-MODEL; 2 history and audit reject UPDATE and DELETE with a test; 3 audit row in the same transaction with a test; 4 schema lint test for prefixes, foreign keys and `row_version`; 5 `error_log` request-id test; 6 ID widths into DATA-MODEL §2 and the AUD and DLG check; 7 split into small PRs; 8 plain-English table of tables; 9 diff limited to the files in scope).

Model plan: build PR 1, PR 2 and PR 5 opus (locks, triggers, same-transaction writers, schema lint); build PR 3 and PR 4 sonnet (plain DDL from DATA-MODEL, token budget per Leo's proxy audit); review opus on every PR (hard stop, risk path db/migrations); fix sonnet first, opus on a second attempt

## Tests

- Unit and integration tests with the existing Jest setup in `apps/api` (`npm test`) and the database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL` and the Postgres 16 service in CI). No new dependency.
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass; migrations run up from an empty database, a second `up` changes nothing, and `down` returns to empty; every acceptance item has a named test.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and checks CI is green on it.

## Merge plan

- Branches: `claude/fs-08` for this plan; build branches `claude/fs-08-audit`, `claude/fs-08-history`, `claude/fs-08-settings`, `claude/fs-08-files-jobs`, `claude/fs-08-lint`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (Risk: high, the builder never merges).
- Commit reference format: `Commits: FS-08: <what changed>`.
- Status document Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`.
- Release policy: no deploy.

## Approved deviations

- `tools/migrate.int.test.mjs` is changed in PR 1 (outside the files in scope): the test used `db/migrations` as its empty folder, which now holds `0001`, so it uses an empty temporary folder and also checks the real migrations up, re-run and down. Leo's proxy OK, issue #59, 2026-11-13.
- `tools/migrate.int.test.mjs` is changed again in PR 3 (outside the files in scope, same reason as PR 1): the real-migrations test lists `0003_settings_lookups_holidays` and the three new tables `holidays`, `lookups` and `settings`, otherwise it fails. Test data only, no change to the runner. Flagged for Leo, issue #59, 2026-11-13.
- PR 3 adds three constraints that the task text does not name but DATA-MODEL and CONFIGURATION require: `holidays_date_scope_unique` (`unique nulls not distinct (date, scope)`, CFG-020 "unique per date and scope"), the supersedes-chain keys on `settings` (`settings_supersedes_id_unique`, `settings_id_key_unique`, composite foreign key `settings_supersedes_same_key`, ENT-001 "a change inserts a new version") and `row_version >= 1` plus a non-empty `holidays.scope` CHECK (profile MUT, §1.1). Lead review of PR 3, issue #59, 2026-11-13.
- PR 4 adds constraints the task text does not name, flagged for Leo (not yet approved): `files.drive_file_id` not null and unique, `files.sha256` format CHECK (64 lower-case hex, optional), `files.size >= 0`, `jobs.attempts <= max_attempts`, a status CHECK (Pending, Running, Done, Failed), `job_schedule.job_type` unique, and a partial unique index `jobs_open_dedupe_unique` on `(type, dedupe_key)` for open jobs. `tools/migrate.int.test.mjs` lists `0004` and the three new tables (outside the files in scope, same reason as PR 1 and PR 3). Issue #59, 2026-11-13.

Risk: high
CI required: yes
Files in scope: db/migrations/, apps/api/src/, docs/DATA-MODEL.md, docs/plan-fs-08.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

APPROVED by Leo on 2026-11-13

## Status

- PR 1 to PR 4 merged by Leo (#61 to #64 range; see issue #59). PR 5 (schema lint and docs) built on `claude/fs-08-lint`, awaiting review and Leo's Merge tap.
- Decisions: `error_log`, `jobs` and `job_schedule` are named identity exceptions in the lint (Leo, issue #59); `error_log.user_id` is on the pending-FK list (found by the lint itself).
- AUD and DLG volume check: 6 digits (999,999) and 4 digits (9,999) are enough; no change.
