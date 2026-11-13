-- FS-08 PR 3: settings (ENT-001, VER), lookups (ENT-003, MUT) and holidays (ENT-004, MUT). Plan: docs/plan-fs-08.md.
-- created_by, updated_by and set_by hold a user_id and have no foreign key yet: users arrives in
-- FS-14, which adds it (plan decision 2). Ids come from the caller in the FS-07 formats
-- (SET-000000, LKP-0000, HOL-000000); allocation is FS-09 (plan decision 3).

-- settings: every business setting as versioned rows (DATA-MODEL ENT-001, §1.1 profile VER).
-- Insert-only: a change inserts a new row that points at the row it supersedes. "Current" is the
-- latest row with effective_from <= the date asked for (read side, FS-10). set_by is the user who
-- saved the version; it stands in for the VER profile's created_by under the name DATA-MODEL
-- ENT-001 gives the field.
-- The supersedes chain is enforced here: a row is superseded at most once (no fork), only by a row
-- with the same setting_key (no cross-key chain) and never by itself. The composite foreign key
-- covers the plain one on supersedes_id, so only the composite key is declared.
create table settings (
  id text primary key constraint settings_id_format check (id ~ '^SET-[0-9]{6}$'),
  setting_key text not null constraint settings_key_not_empty check (setting_key <> ''),
  value text not null constraint settings_value_size check (length(value) <= 50000),
  value_type text not null constraint settings_value_type_not_empty check (value_type <> ''),
  "group" text not null constraint settings_group_not_empty check ("group" <> ''),
  effective_from date not null,
  set_by text,
  reason text,
  supersedes_id text,
  created_at timestamptz not null default now(),
  constraint settings_key_effective_from_unique unique (setting_key, effective_from),
  -- target of the composite foreign key below (id is already unique as the primary key)
  constraint settings_id_key_unique unique (id, setting_key),
  constraint settings_supersedes_id_unique unique (supersedes_id),
  constraint settings_supersedes_same_key foreign key (supersedes_id, setting_key)
    references settings (id, setting_key),
  constraint settings_not_self_superseding check (supersedes_id is null or supersedes_id <> id)
);

-- No separate (setting_key, effective_from desc) index: settings_key_effective_from_unique already
-- indexes that pair and PostgreSQL scans a btree index in either direction.

-- Insert-only, enforced by the database: UPDATE, DELETE and TRUNCATE are rejected.
create function settings_insert_only() returns trigger language plpgsql as $$
begin
  raise exception 'settings is insert-only: % is not allowed', tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger settings_no_update_delete
  before update or delete on settings
  for each row execute function settings_insert_only();

create trigger settings_no_truncate
  before truncate on settings
  for each statement execute function settings_insert_only();

-- lookups: the dropdown lists (DATA-MODEL ENT-003, profile MUT). Admin can add values; a system
-- value (for example the location type Store, D072) cannot be disabled.
create table lookups (
  id text primary key constraint lookups_id_format check (id ~ '^LKP-[0-9]{4}$'),
  category text not null constraint lookups_category_not_empty check (category <> ''),
  value text not null constraint lookups_value_not_empty check (value <> ''),
  label text not null constraint lookups_label_not_empty check (label <> ''),
  sort_order integer not null default 0,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  is_active boolean not null default true,
  row_version integer not null default 1,
  legacy_ref text,
  constraint lookups_category_value_unique unique (category, value),
  constraint lookups_row_version_positive check (row_version >= 1),
  -- A system value cannot be disabled. The row must stay is_system while it is a system value: the
  -- check cannot stop an UPDATE that clears is_system and is_active in one statement, so the
  -- FS-10 LookupService (is_system is not editable) guards that path (see db/migrations/README.md).
  constraint lookups_system_stays_active check (not is_system or is_active)
);

-- holidays: the holiday calendar used for working-day counts (DATA-MODEL ENT-004, D036, profile MUT).
-- CFG-020 says a date is unique per date and scope. scope is nullable (DATA-MODEL names no values),
-- so the unique constraint uses NULLS NOT DISTINCT (PostgreSQL 15 and later): two rows with the same
-- date and no scope are a duplicate as well.
create table holidays (
  id text primary key constraint holidays_id_format check (id ~ '^HOL-[0-9]{6}$'),
  date date not null,
  name text not null constraint holidays_name_not_empty check (name <> ''),
  -- an empty scope would be a second "no scope" next to NULL in the unique constraint below
  scope text constraint holidays_scope_not_empty check (scope is null or scope <> ''),
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  is_active boolean not null default true,
  row_version integer not null default 1,
  legacy_ref text,
  constraint holidays_date_scope_unique unique nulls not distinct (date, scope),
  constraint holidays_row_version_positive check (row_version >= 1)
);

-- No separate (date) index: holidays_date_scope_unique indexes (date, scope) and date leads it.
