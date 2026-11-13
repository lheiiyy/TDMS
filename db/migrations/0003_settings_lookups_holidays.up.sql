-- FS-08 PR 3: settings (ENT-001, VER), lookups (ENT-003, MUT) and holidays (ENT-004, MUT). Plan: docs/plan-fs-08.md.
-- created_by, updated_by and set_by hold a user_id and have no foreign key yet: users arrives in
-- FS-14, which adds it (plan decision 2). Ids come from the caller in the FS-07 formats
-- (SET-000000, LKP-0000, HOL-000000); allocation is FS-09 (plan decision 3).

-- settings: every business setting as versioned rows (DATA-MODEL ENT-001, §1.1 profile VER).
-- Insert-only: a change inserts a new row that points at the row it supersedes. "Current" is the
-- latest row with effective_from <= the date asked for (read side, FS-10). set_by is the user who
-- saved the version (the VER profile's created_by).
create table settings (
  id text primary key constraint settings_id_format check (id ~ '^SET-[0-9]{6}$'),
  setting_key text not null constraint settings_key_not_empty check (setting_key <> ''),
  value text not null constraint settings_value_size check (length(value) <= 50000),
  value_type text not null constraint settings_value_type_not_empty check (value_type <> ''),
  "group" text not null constraint settings_group_not_empty check ("group" <> ''),
  effective_from date not null,
  set_by text,
  reason text,
  supersedes_id text references settings (id),
  created_at timestamptz not null default now(),
  constraint settings_key_effective_from_unique unique (setting_key, effective_from),
  constraint settings_not_self_superseding check (supersedes_id is null or supersedes_id <> id)
);

create index settings_key_effective_from_idx on settings (setting_key, effective_from desc);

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
  constraint lookups_system_stays_active check (not is_system or is_active)
);

-- holidays: the holiday calendar used for working-day counts (DATA-MODEL ENT-004, D036, profile MUT).
create table holidays (
  id text primary key constraint holidays_id_format check (id ~ '^HOL-[0-9]{6}$'),
  date date not null,
  name text not null constraint holidays_name_not_empty check (name <> ''),
  scope text,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  is_active boolean not null default true,
  row_version integer not null default 1,
  legacy_ref text
);

create index holidays_date_idx on holidays (date);
