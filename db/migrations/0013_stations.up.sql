-- FS-29 T4: stations (DATA-MODEL ENT-014, profile MUT). Plan: docs/plan-fs-29.md; schema OK: Leo, issue #160 (S1).
-- The id_counters CHECK already lists STN (0005, no year part), so it is not changed here.
-- Columns as plan S1: id, name, certification_required, validity_months, status, row_version and the audit
-- columns; no other column. Brand scope is not built (plan S3).
-- name is 1 to 80 characters, not blank, and unique among active stations without regard to case;
-- certification_required has no default (the create request must send it); validity_months is 1 to 120,
-- set when a certificate is required and null otherwise (plan S1 and S2).
create table stations (
  id text primary key constraint stations_id_format check (id ~ '^STN-[0-9]{4}$'),
  name text not null
    constraint stations_name_length check (char_length(name) between 1 and 80)
    constraint stations_name_not_blank check (name ~ '\S'),
  certification_required boolean not null,
  validity_months integer constraint stations_validity_months_range check (validity_months between 1 and 120),
  status text not null default 'active' constraint stations_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint stations_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint stations_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint stations_updated_by_fk references users (id),
  constraint stations_validity_months_rule check (
    (certification_required and validity_months is not null)
    or (not certification_required and validity_months is null)
  )
);

create unique index stations_name_active_unique on stations (lower(name)) where status = 'active';
