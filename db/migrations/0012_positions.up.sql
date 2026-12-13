-- FS-29 T3: positions (DATA-MODEL ENT-013, profile MUT). Plan: docs/plan-fs-29.md; schema OK: Leo, issue #160 (S1).
-- The id_counters CHECK already lists POS (0005, no year part), so it is not changed here.
-- Columns as plan S1: id, name, level, requires_ho_techval, status, row_version and the audit columns; no
-- other column. Brand scope is not built (plan S3: DATA-MODEL defines no column or table for it).
-- name is 1 to 80 characters, not blank, and unique among active positions without regard to case;
-- level is staff or manager; requires_ho_techval has no default (the create request must send it).
create table positions (
  id text primary key constraint positions_id_format check (id ~ '^POS-[0-9]{4}$'),
  name text not null
    constraint positions_name_length check (char_length(name) between 1 and 80)
    constraint positions_name_not_blank check (name ~ '\S'),
  level text not null constraint positions_level_valid check (level in ('staff', 'manager')),
  requires_ho_techval boolean not null,
  status text not null default 'active' constraint positions_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint positions_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint positions_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint positions_updated_by_fk references users (id)
);

create unique index positions_name_active_unique on positions (lower(name)) where status = 'active';
