-- FS-28 T1: brands (DATA-MODEL ENT-010, profile MUT). Plan: docs/plan-fs-28.md; schema OK: Leo, issue #158 (L1).
-- The id_counters CHECK already lists BRD (0005, no year part), so it is not changed here.
-- Columns as plan L1: id, code, name, colour, status, row_version and the audit columns; no other column.
-- `status` (active, inactive) carries the active flag, as on users (0007). Field rules are plan L5:
-- code 2 to 10 capital letters or digits and permanent; name 1 to 80 characters and unique among active
-- brands; colour #RRGGBB or no colour (null). created_by and updated_by point at users.
create table brands (
  id text primary key constraint brands_id_format check (id ~ '^BRD-[0-9]{4}$'),
  code text not null constraint brands_code_format check (code ~ '^[A-Z0-9]{2,10}$'),
  name text not null
    constraint brands_name_length check (char_length(name) between 1 and 80)
    constraint brands_name_not_blank check (name ~ '\S'),
  colour text constraint brands_colour_format check (colour is null or colour ~ '^#[0-9A-Fa-f]{6}$'),
  status text not null default 'active' constraint brands_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint brands_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint brands_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint brands_updated_by_fk references users (id)
);

-- code is unique without regard to case (plan L1); name is unique among active brands only (plan L5).
create unique index brands_code_unique on brands (lower(code));
create unique index brands_name_active_unique on brands (name) where status = 'active';

-- code is permanent (ENT-010): any UPDATE that changes it is refused.
create function brands_code_permanent() returns trigger language plpgsql as $$
begin
  if new.code is distinct from old.code then
    raise exception 'brands: code is permanent and cannot change'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger brands_code_permanent
  before update on brands
  for each row execute function brands_code_permanent();
