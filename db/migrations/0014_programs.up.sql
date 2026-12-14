-- FS-29 T5: training_programs (DATA-MODEL ENT-019, profile MUT; the API calls them programs). Plan:
-- docs/plan-fs-29.md; schema OK: Leo, issue #160 (S1). The table keeps the DATA-MODEL name.
-- The id_counters CHECK already lists PRG (0005, no year part), so it is not changed here.
-- Columns as plan S1: id, name, training_type, duration_days, has_post_test, status, row_version and the
-- audit columns; no other column.
-- name is 1 to 80 characters, not blank, and unique among active programs without regard to case.
-- training_type is the value of a lookup of the category training_type; the service checks it against an
-- active lookup (no foreign key: lookups are keyed on id). duration_days is 1 to 3650 (plan S2: the unit
-- is days). has_post_test has no default (the create request must send it).
create table training_programs (
  id text primary key constraint training_programs_id_format check (id ~ '^PRG-[0-9]{4}$'),
  name text not null
    constraint training_programs_name_length check (char_length(name) between 1 and 80)
    constraint training_programs_name_not_blank check (name ~ '\S'),
  training_type text not null
    constraint training_programs_training_type_length check (char_length(training_type) between 1 and 200)
    constraint training_programs_training_type_not_blank check (training_type ~ '\S'),
  duration_days integer not null
    constraint training_programs_duration_days_range check (duration_days between 1 and 3650),
  has_post_test boolean not null,
  status text not null default 'active' constraint training_programs_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint training_programs_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint training_programs_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint training_programs_updated_by_fk references users (id)
);

create unique index training_programs_name_active_unique on training_programs (lower(name)) where status = 'active';
