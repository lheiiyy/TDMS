-- FS-34 T1: persons (DATA-MODEL ENT-020, profile MUT) and person_aliases (ENT-021, profile APP).
-- Plan: docs/plan-fs-34.md (L3, option A). SYNTHETIC DATA ONLY until the personal-data gate allows more (D096, D097).
-- The id_counters CHECK already lists PER and PAL (0005, six digits, no year part).
-- Beyond DATA-MODEL (L3): one column, persons.merged_into_id, and two plain indexes (duplicate check D006, alias lookup).
-- `mobile` is stored as the normalised digit string (L2). A person is never deleted: is_active is the only switch.
create table persons (
  id text primary key constraint persons_id_format check (id ~ '^PER-[0-9]{6}$'),
  first_name text not null
    constraint persons_first_name_length check (char_length(first_name) between 1 and 80)
    constraint persons_first_name_not_blank check (first_name ~ '\S'),
  middle_name text
    constraint persons_middle_name_length check (middle_name is null or char_length(middle_name) between 1 and 80),
  last_name text not null
    constraint persons_last_name_length check (char_length(last_name) between 1 and 80)
    constraint persons_last_name_not_blank check (last_name ~ '\S'),
  suffix text constraint persons_suffix_length check (suffix is null or char_length(suffix) between 1 and 20),
  mobile text not null constraint persons_mobile_format check (mobile ~ '^[0-9]{7,15}$'),
  birth_date date,
  legacy_ref text constraint persons_legacy_ref_not_blank check (legacy_ref is null or btrim(legacy_ref) <> ''),
  is_active boolean not null default true,
  -- the survivor of a merge (L3); set only together with is_active = false
  merged_into_id text constraint persons_merged_into_fk references persons (id),
  row_version integer not null default 1 constraint persons_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint persons_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint persons_updated_by_fk references users (id),
  constraint persons_merge_not_self check (merged_into_id is null or merged_into_id <> id),
  constraint persons_merge_inactive check (merged_into_id is null or is_active = false)
);
create index persons_duplicate_idx on persons (lower(last_name), lower(first_name), mobile);

create table person_aliases (
  id text primary key constraint person_aliases_id_format check (id ~ '^PAL-[0-9]{6}$'),
  person_id text not null constraint person_aliases_person_fk references persons (id),
  alias_type text not null constraint person_aliases_type_values check (alias_type in ('TEMP', 'HR_NO')),
  value text not null
    constraint person_aliases_value_length check (char_length(value) between 1 and 40)
    constraint person_aliases_value_not_blank check (value ~ '\S'),
  valid_from date not null,
  valid_to date,
  created_at timestamptz not null default now(),
  created_by text constraint person_aliases_created_by_fk references users (id),
  constraint person_aliases_window check (valid_to is null or valid_to >= valid_from)
);
create index person_aliases_lookup_idx on person_aliases (alias_type, value);
create index person_aliases_person_idx on person_aliases (person_id);

-- users.person_id was nullable text with no key until persons existed (0007); it is empty today, so the key is safe.
alter table users add constraint users_person_fk foreign key (person_id) references persons (id);
