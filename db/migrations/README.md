# db/migrations

The SQL files here are the single schema source (PLAN section 3). Prisma is only the query client: `apps/api/prisma/schema.prisma` is generated from a migrated database with `npm run db:pull -w apps/api` and is never used to change the schema.

FS-03 shipped the tool; the tables arrive from FS-08 on, each slice with Leo's schema OK. `0001_audit_and_error_log` (FS-08 PR 1) creates `audit_log` (append-only, enforced by a trigger) and `error_log`; `0002_history_tables` (FS-08 PR 2) creates `status_history` and `record_history`, append-only the same way; `0003_settings_lookups_holidays` (PR 3) creates `settings` (insert-only), `lookups` and `holidays`; `0004_files_jobs` (PR 4) creates `files` (MUT), `jobs` and `job_schedule`; `0005_id_counters` (FS-09 PR 1) creates `id_counters` (SYS), the ID allocator's counters; `0006_settings_bundles` (FS-12 PR 1) creates `settings_bundles` (VER) and `settings_bundle_members` (APP), both insert-only, and extends the `id_counters` CHECK with `SBV` and `SBM`.; `0007_auth` (FS-14 PR 1) creates `roles` (seed), `users` (MUT) and `sessions`, and gives `audit_log.user_id` its foreign key; `0008_role_permissions` (FS-18 T2) creates `role_permissions` (insert-only); `0009_brands` (FS-28 T1) creates `brands` (MUT); `0010_brands_name_ci` (FS-29 T1) makes the active-name uniqueness of `brands` ignore case; `0011_regions`, `0012_positions`, `0013_stations` and `0014_programs` (FS-29 T2 to T5) create `regions`, `positions`, `stations` and `training_programs` (MUT); `0015_locations` (FS-29 T9) creates `locations` (MUT); `0018_recycle_bin_reassignment_queue` (FS-24 T2) creates `recycle_bin` (APP) and `reassignment_queue` (MUT); `0019_approval_requests` (FS-19 T2) creates `approval_requests` (MUT, with the status `withdrawn`).

## Notes on `0010_brands_name_ci` to `0014_programs` (FS-29 PR 1)

- Schema OK: Leo, issue #160 (plan S1, S2, S3 and S9 of `docs/plan-fs-29.md`, recommended options). The `id_counters` CHECK already lists `REG`, `POS`, `STN` and `PRG` (0005, no year part), so it is not changed.
- `0010_brands_name_ci`: drops `brands_name_active_unique` and creates it again on `lower(name)`, still only where `status = 'active'`. It fails, and changes nothing, if two active brands already share a name in another case. `down` restores the FS-28 index on `name`. No column change.
- `0011` to `0014`: each new table has the MUT columns of `0009` (`id` with its `<PREFIX>-nnnn` CHECK, `status` active or inactive, `row_version` with `>= 1`, `created_at`, `created_by`, `updated_at`, `updated_by`, the last two keys to `users`), no `is_active` and no `legacy_ref`, a `name` of 1 to 80 characters that is not blank, and the partial unique index `<table>_name_active_unique` on `lower(name)` where `status = 'active'`. No trigger (no permanent column).
- `0012_positions`: `level` (`staff` or `manager`), `requires_ho_techval` (boolean, not null, no default). Brand scope is not built (plan S3).
- `0013_stations`: `certification_required` (boolean, not null, no default), `validity_months` (1 to 120); `stations_validity_months_rule` requires a validity with a certificate and none without.
- `0014_programs`: the table is `training_programs` (DATA-MODEL ENT-019); `training_type` (1 to 200 characters, not blank; checked by the service against an active lookup of the category `training_type`, no foreign key), `duration_days` (1 to 3650, plan S2), `has_post_test` (boolean, not null, no default).
- Each `down` drops its table (and with it its index); the counter rows in `id_counters` stay.

## Notes on `0015_locations` (FS-29 PR 2)

- DATA-MODEL ENT-012. Schema OK: Leo, issue #160 (plan S1, S4 and S6 of `docs/plan-fs-29.md`, recommended options). The `id_counters` CHECK already lists `LOC` (0005, no year part), so it is not changed.
- Columns: `id` (`LOC-nnnn`), `location_type`, `name`, `brand_id` (not null, key to `brands`), `region_id` (null, key to `regions`), `date_opened`, `date_closed`, `visit_frequency`, `ownership_type`, `address`, then the MUT columns of `0009`. `locations_dates_order` refuses a closing date before the opening date. `location_type` and `visit_frequency` are checked by the service against active lookups (no foreign key). No other column.
- `locations_name_active_unique` is unique on `(brand_id, lower(name))` where `status = 'active'`; `locations_region_idx` serves the region filter.
- The `down` drops the table (and its indexes); the `LOC` counter row stays.

## Notes on `0022_import_master_kinds` (FS-32 PR 1)

- Schema OK: Leo, issue #206 (plan S1 option A of `docs/plan-fs-32.md`). Only the CHECK `import_batches_kind_values` is replaced: it adds `brand`, `region`, `store`, `position` and `station` to `trainee`, `hr_employee`, `history` and `other`. No new table or column; the five master tables get no `legacy_ref` column (S2 A).
- `down` restores the four FS-31 kinds. It fails, and changes nothing, while a batch of a master kind exists, because import batches are never deleted (ENT-047). Local development and tests only.

## Notes on `0027_settings_default_seed` (FS-40-SETTINGSEED)

- Schema OK: Leo, issue #251 (`docs/plan-fs-40-settingseed.md`). Data only: no new table, column or index. It loads the documented default of every registered setting key (CFG-108, CFG-001 to CFG-003, CFG-062.photos_per_finding, CFG-062.max_file_size_mb, CFG-105, CFG-093) that has no row at all, dated 2026-12-12.
- The `up` file is generated from `SETTING_DEFINITIONS` by `tools/gen-settings-seed.mjs`: do not edit it by hand. `node tools/gen-settings-seed.mjs --check` fails if the file differs from the registry.
- Idempotent: a key with any row (bootstrap or an Admin value of any date) is skipped, so an existing or later value is never overwritten. Ids come from the `SET` counter in `id_counters`. When at least one row is inserted, one `audit_log` row `SETTINGS.SEEDED` is written in the same transaction.
- `down` removes only the seed rows (by their reason text) that no later row supersedes. `settings` is insert-only, so the `down` turns the trigger `settings_no_update_delete` off for its delete and on again in the same transaction. The counter rows and the audit row stay. Local development and tests only.

## Notes on `0026_permission_matrix_seed` (FS-40-PERMSEED)

- Schema OK: Leo, issue #249 (`docs/plan-fs-40-permseed.md`). Data only: no new table, column or index. It loads the permission matrix (PERMISSIONS Appendix A, D094) into `role_permissions`: one row per PERM id for each of the roles O, S, M, Sr and A, effective from 2026-12-12T00:00:00Z. Store Head and Area Manager get no rows (denied).
- The `up` file is generated from the shared `permissionMatrix` data by `tools/gen-permission-seed.mjs`: do not edit it by hand. `node tools/gen-permission-seed.mjs --check` fails if the file differs from the data.
- Idempotent: a role and PERM id that already has a row at the seed instant is skipped, and a later Admin edit (a later `effective_from`) is never touched. The ids come from the `RPM` counter in `id_counters`. When at least one row is inserted, one `audit_log` row `PERMISSION_MATRIX.SEEDED` is written in the same transaction.
- `down` removes only the rows of the seed instant that no later row supersedes: a superseded seed row and the Admin edit that replaced it stay. `role_permissions` is insert-only, so the `down` turns the trigger `role_permissions_no_update_delete` off for its delete and on again in the same transaction. The `RPM` and `AUD` counter rows and the audit row stay. Local development and tests only: do not run it on a database that holds a live matrix.

## Notes on `0009_brands`

- DATA-MODEL ENT-010. Schema OK: Leo, issue #158 (plan L1 of `docs/plan-fs-28.md`, recommended option). The `id_counters` CHECK already lists `BRD` (0005, no year part), so it is not changed.
- Columns: `id` (`BRD-nnnn`), `code`, `name`, `colour`, `status` (`active`, `inactive`), `row_version`, `created_at`, `created_by`, `updated_at`, `updated_by`. No other column. `status` carries the active flag, as `users.status` does (0007); there is no `is_active` and no `legacy_ref` column.
- Field rules (plan L5): `code` 2 to 10 capital letters or digits (`brands_code_format`), unique without regard to case (`brands_code_unique` on `lower(code)`); `name` 1 to 80 characters and not blank, unique among active brands (partial index `brands_name_active_unique`); `colour` `#RRGGBB` or null (no colour).
- `code` is permanent: the BEFORE UPDATE row trigger `brands_code_permanent` refuses any change of it. The schema lint lists `brands` as a guarded table (a mutable table with a named row guard; not append-only).
- `created_by` and `updated_by` have their foreign key to `users`.
- `down` drops the table and the trigger function; the `BRD` counter row in `id_counters` stays.

## Notes on `0008_role_permissions`

FS-18 T2 (schema OK: Leo, issue #156, L4) creates `role_permissions` (ENT-026, insert-only: update, delete and truncate are refused by triggers). Columns: `id` (`RPM-nnnnnn`), `role_code` (key to `roles`), `permission_code` (`PERM-nnn`), `scope_kind` (all, brand, stores, own), `decision` (allow, deny), `effective_from`, `supersedes_id` (key to the same table), `created_at`, `created_by`. One row per role, PERM id and `effective_from`. No row means deny. The matrix rows come from the FS-18 seed (development, test and staging only); the production load path is decided later (plan L5). The `down` file removes the table and the trigger function; the `id_counters` row for RPM stays.

## Notes on `0007_auth`

- DATA-MODEL ENT-024, ENT-025 and ENT-030. Schema OK: Leo, issue #103 (plan decision 2 of `docs/plan-fs-14.md`).
- `users.person_id` is nullable with no foreign key (`persons` does not exist yet). `USR` stays 4 digits (`USR-0001`). The `id_counters` CHECK already lists `USR`, so it is not changed.
- `users` carries the throttle counters (`failed_attempts`, `cooldown_until`) and `must_change_password`; `password_hash` is an argon2id PHC string. `short_name` and `email` are unique among active users (partial unique indexes).
- `sessions.token_hash` is the 32-byte SHA-256 of the token; the token itself is never stored. `sessions.id` is a bigint identity (a named lint exception, like `jobs`). `ended_at` and `ended_reason` are set together or not at all.
- `roles` has the primary key `role_code` and no `id` column (a named lint exception); `up` inserts the seven fixed roles.
- `audit_log_user_fk` is added to `audit_log`; it fails if an existing audit row holds a user id that is not a user. `down` drops the key, then `sessions`, `users` and `roles`; audit rows are kept.
- The other user-reference columns (`created_by`, `updated_by`, `set_by`, `uploaded_by` and `user_id` on the earlier tables) still have no key; the schema lint lists them as pending.

## Notes on `0006_settings_bundles`

- DATA-MODEL ENT-009 (one heading for both tables). Schema OK: Leo, issue #81 (plan decisions 1, 2 and 5 of `docs/plan-fs-12.md`).
- Both tables are insert-only (`settings_bundles_insert_only()` serves both). `settings_bundles` has the `settings` supersedes chain rules plus `settings_bundles_first_version_only_unsuperseding`: version 1, and only version 1, has no `supersedes_id`.
- `settings_bundle_members_insert_guard` (BEFORE INSERT) refuses (a) a member whose settings version starts after the bundle version's `effective_from` and (b) a member added outside the transaction that created its bundle version. (b) compares the bundle row's `created_at` with `now()`, which is the transaction start time and is the same inside savepoints; `xmin` was tested and fails under a savepoint. A bundle row inserted with a `created_at` other than `now()` can never get a member. The schema lint lists this guard as a named extra trigger.
- `settings` is now referenced by `settings_bundle_members`, so a plain `TRUNCATE settings` stops at the foreign key before the insert-only lock (with `CASCADE` it reaches the lock).
- The `id_counters` CHECK is dropped and re-added with `SBV` and `SBM`. `down` restores the 0005 CHECK, which is refused while an `SBV` or `SBM` counter row exists (counter rows cannot be deleted).

## Notes on `0005_id_counters`

- Primary key `(prefix, year)`; `year` is 0 for a prefix with no year part. A CHECK ties each prefix to the FS-07 registry (`packages/shared/src/ids.ts`): no-year prefixes need year 0, the others a year of 1 to 9999. If the registry gains a prefix, a new migration must extend the CHECK.
- A trigger rejects a lower `last_value`, a change of the key, any DELETE and any TRUNCATE. Raising `last_value` is allowed: that is the allocation (`insert ... on conflict do update ... returning`).
- No `id` column and no `row_version`: the table is internal to `IdService` and is a named exception in the schema lint.

## Notes on `0004_files_jobs`

- `jobs.id` and `job_schedule.id` are `bigint generated always as identity`, not FS-07 registry IDs: they are internal queue rows that users never see, the same named exception as `error_log` (Leo, issue #59). `files.id` keeps the registry format `FIL-000000`. The PR 5 schema lint lists `error_log`, `jobs` and `job_schedule` as named exceptions.
- `jobs` and `job_schedule` have no field list in DATA-MODEL; the columns are the ones Leo confirmed in plan decision 1 of `docs/plan-fs-08.md`. `job_schedule` has one row per `job_type`.
- `jobs_open_dedupe_unique` is a partial unique index: at most one Pending or Running job per `(type, dedupe_key)`; a Done or Failed job no longer blocks the key, and a job with no `dedupe_key` is never deduplicated.
- `files.drive_file_id` is the private FileStore key (not null, unique); `files.sha256` is optional (a dagger field) and, when set, is 64 lower-case hex characters. These NOT NULL, UNIQUE and format rules are Code's reading of ENT-005, flagged for Leo in the plan.

## Notes on `0003_settings_lookups_holidays`

- `settings` supersedes chain: `settings_supersedes_id_unique` lets a row be superseded only once (no fork), the composite foreign key `settings_supersedes_same_key` (against `settings_id_key_unique`) keeps a chain inside one `setting_key`, and `settings_not_self_superseding` stops a row pointing at itself. The composite key covers the plain foreign key on `supersedes_id`, so only the composite one is declared.
- `settings.set_by` is the VER profile's `created_by` under the name DATA-MODEL ENT-001 gives it (the user who saved the version). The PR 5 schema lint must accept `set_by` in place of `created_by` on `settings`.
- No `(setting_key, effective_from desc)` index and no `(date)` index: `settings_key_effective_from_unique` and `holidays_date_scope_unique` already index those columns and PostgreSQL scans a btree index in either direction.
- `holidays_date_scope_unique` uses `unique nulls not distinct` (PostgreSQL 15 and later) because `scope` is nullable: the same date twice without a scope is a duplicate as well (CFG-020).
- **Known gap:** `lookups_system_stays_active` only sees the new row, so one `update lookups set is_system = false, is_active = false` passes it and disables a system value. A CHECK cannot read the old row. `is_system` is not editable through the FS-10 `LookupService`, which is where this path is closed; the integration test records the gap.

## Conventions

- Two files per migration: `NNNN_name.up.sql` and `NNNN_name.down.sql` (four-digit version, lower-case name with underscores). A migration without both files is refused.
- Versions only go up. A migration older than the latest applied one is refused.
- Do not edit a migration that has been applied anywhere: its checksum is stored in `_meta` and a change is refused. Add a new migration instead.
- Each migration runs in one transaction together with its `_meta` row, so a failure leaves nothing half applied.
- `down` is for local development and tests. It refuses to run when `NODE_ENV=production`.

## Commands

```
DATABASE_URL=... node tools/migrate.mjs up [--steps n]
DATABASE_URL=... node tools/migrate.mjs down [--steps n]   # default 1
DATABASE_URL=... node tools/migrate.mjs status
```

The URL is read from `DATABASE_URL` only (see `.env.example`) and is never printed. Sample migrations used by the tests live in `tools/fixtures/migrations/`.

## Notes on `0018_recycle_bin_reassignment_queue` (FS-24)

- DATA-MODEL ENT-116 and ENT-115. Schema OK: Leo, issue #181 (ISS-P1-16: the queue is its own table). The `id_counters` CHECK already lists `RAQ` and `RCB` (0005, no year part), so it is not changed. Purge is not built (CD-25 deferred).
- `recycle_bin`: `id` (`RCB-nnnnnn`), `table_name`, `record_id`, `snapshot` (jsonb; the service refuses a snapshot over 50,000 characters of compact JSON, and the table has no length check so the two measures cannot disagree), `reason` (not blank), `deleted_by` and `restored_by` (keys to `users`), `deleted_at`, `restored_at`. A partial unique index allows one unrestored bin row per record. No `row_version`. A trigger (`recycle_bin_guard`) rejects DELETE and TRUNCATE and any UPDATE except the one-time setting of `restored_by` and `restored_at`.
- `reassignment_queue`: `id` (`RAQ-nnnnnn`), `source_type`, `source_id`, `previous_owner` (no key: a record of the past), `reason`, `status` (`Queued`, `Reassigned`, `Closed`), `resolved_by` (key to `users`), `resolved_at`, `resolution` (`reassigned`, `closed`), `new_assignee`, `remark`, then `row_version` and `created_at`. `reassignment_queue_resolved_consistent` ties each status to its resolved columns (a closed item keeps its reason in `remark`). A partial unique index allows one Queued item per source record.
- The `down` drops both tables; the counter rows stay.

FS-19 T2 (schema OK: Leo, ISS-P2-09, 2026-12-18) creates `approval_requests` (ENT-114, MUT): kinds DELEGATION, EMPLOYEE_DEACTIVATION and CAPAR_CLOSURE; statuses pending, approved, rejected and withdrawn; `decided_by` and `decided_at` together with a decided status; a reason for rejected and withdrawn; one pending request per kind and subject. The `down` drops the table; the `APR` counter row stays.

FS-20 T2 (schema OK: Leo, issue #187, 2026-12-21) creates `delegations` (ENT-029, MUT): `DLG-nnnn` ids, delegator and delegate keys to `users` (never equal), `role_code` limited to supervisor, manager or senior, `start_date` and `end_date` (end not before start), a non-blank `reason`, and a `status` of `requested` or `cancelled` only (the decision lives in `approval_requests`, the rest is derived from the dates). The `down` drops the table; the `DLG` counter row stays.
