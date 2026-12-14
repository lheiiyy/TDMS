-- FS-29 T9: locations (DATA-MODEL ENT-012, profile MUT; a Store is a location whose location_type is Store,
-- D045). Plan: docs/plan-fs-29.md; schema OK: Leo, issue #160 (S1, S2, S4). Only the columns DATA-MODEL
-- names; the standard MUT columns as 0009_brands.
-- The id_counters CHECK already lists LOC (0005, no year part), so it is not changed here.
-- location_type and visit_frequency are values of the lookup categories location_type and visit_frequency;
-- the service checks them against an active lookup (no foreign key: lookups are keyed on id).
-- status is active or inactive (plan S4); the closing date is date_closed, never before date_opened.
-- brand_id is required; region_id is a filter only (D005) and may be empty.
-- name is 1 to 80 characters, not blank, and unique among the active locations of one brand without
-- regard to case.
create table locations (
  id text primary key constraint locations_id_format check (id ~ '^LOC-[0-9]{4}$'),
  location_type text not null
    constraint locations_location_type_length check (char_length(location_type) between 1 and 200)
    constraint locations_location_type_not_blank check (location_type ~ '\S'),
  name text not null
    constraint locations_name_length check (char_length(name) between 1 and 80)
    constraint locations_name_not_blank check (name ~ '\S'),
  brand_id text not null constraint locations_brand_fk references brands (id),
  region_id text constraint locations_region_fk references regions (id),
  date_opened date,
  date_closed date,
  visit_frequency text
    constraint locations_visit_frequency_length check (char_length(visit_frequency) between 1 and 200)
    constraint locations_visit_frequency_not_blank check (visit_frequency ~ '\S'),
  ownership_type text
    constraint locations_ownership_type_length check (char_length(ownership_type) between 1 and 40)
    constraint locations_ownership_type_not_blank check (ownership_type ~ '\S'),
  address text
    constraint locations_address_length check (char_length(address) between 1 and 200)
    constraint locations_address_not_blank check (address ~ '\S'),
  status text not null default 'active' constraint locations_status_valid check (status in ('active', 'inactive')),
  row_version integer not null default 1 constraint locations_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint locations_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint locations_updated_by_fk references users (id),
  constraint locations_dates_order check (date_closed is null or date_opened is null or date_closed >= date_opened)
);

create unique index locations_name_active_unique on locations (brand_id, lower(name)) where status = 'active';
create index locations_region_idx on locations (region_id);
