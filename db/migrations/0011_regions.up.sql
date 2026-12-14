-- FS-29 T2: regions (DATA-MODEL ENT-011, profile MUT). Plan: docs/plan-fs-29.md; schema OK: Leo, issue #160 (S1).
-- The id_counters CHECK already lists REG (0005, no year part), so it is not changed here.
-- Columns as plan S1: id, name, status, row_version and the audit columns; no other column (DATA-MODEL
-- gives a region only a name; no code column). A region is a filter only, not an assignment (D005).
-- name is 1 to 80 characters, not blank, and unique among active regions without regard to case.
create table regions (
  id text primary key constraint regions_id_format check (id ~ '^REG-[0-9]{4}$'),
  name text not null
    constraint regions_name_length check (char_length(name) between 1 and 80)
    constraint regions_name_not_blank check (name ~ '\S'),
  status text not null default 'active' constraint regions_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint regions_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint regions_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint regions_updated_by_fk references users (id)
);

create unique index regions_name_active_unique on regions (lower(name)) where status = 'active';
