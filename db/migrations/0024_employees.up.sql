-- FS-35 T1: employees (DATA-MODEL ENT-022, profile MUT) and employee_assignments (ENT-023, profile APP).
-- Plan: docs/plan-fs-35.md (L2, L3, L5; approved on issue #221). SYNTHETIC DATA ONLY until the personal-data gate allows more (D096, D097).
-- The id_counters CHECK already lists EMP and ASG (0005, six digits, no year part).
-- hr_employee_no is TEXT (L2): 1 to 20 characters, no white space or control characters, compared exactly. It is never numeric.
-- Beyond DATA-MODEL (L3): the partial unique index on the active HR number and two plain indexes. No station column (L5).
-- status is active or deactivated, the two system statuses (CFG-014). An employee is never deleted.
create table employees (
  id text primary key constraint employees_id_format check (id ~ '^EMP-[0-9]{6}$'),
  person_id text not null constraint employees_person_fk references persons (id) constraint employees_person_unique unique,
  hr_employee_no text not null
    constraint employees_hr_employee_no_format check (hr_employee_no ~ '^[^[:space:][:cntrl:]]{1,20}$'),
  location_id text not null constraint employees_location_fk references locations (id),
  position_id text not null constraint employees_position_fk references positions (id),
  employment_type text
    constraint employees_employment_type_length check (employment_type is null or char_length(employment_type) between 1 and 40)
    constraint employees_employment_type_not_blank check (employment_type is null or employment_type ~ '\S'),
  agency_name text
    constraint employees_agency_name_length check (agency_name is null or char_length(agency_name) between 1 and 80)
    constraint employees_agency_name_not_blank check (agency_name is null or agency_name ~ '\S'),
  status text not null default 'active' constraint employees_status_valid check (status in ('active', 'deactivated')),
  date_hired date,
  regularization_date date,
  date_separated date,
  legacy_ref text constraint employees_legacy_ref_not_blank check (legacy_ref is null or btrim(legacy_ref) <> ''),
  row_version integer not null default 1 constraint employees_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint employees_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint employees_updated_by_fk references users (id)
);
create unique index employees_hr_employee_no_active_unique on employees (hr_employee_no) where status = 'active';
create index employees_location_idx on employees (location_id);

create table employee_assignments (
  id text primary key constraint employee_assignments_id_format check (id ~ '^ASG-[0-9]{6}$'),
  employee_id text not null constraint employee_assignments_employee_fk references employees (id),
  location_id text not null constraint employee_assignments_location_fk references locations (id),
  position_id text not null constraint employee_assignments_position_fk references positions (id),
  effective_from date not null,
  effective_to date,
  reason text
    constraint employee_assignments_reason_length check (reason is null or char_length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  created_by text constraint employee_assignments_created_by_fk references users (id),
  constraint employee_assignments_window check (effective_to is null or effective_to >= effective_from)
);
create index employee_assignments_employee_idx on employee_assignments (employee_id, effective_from);
