-- FS-14 PR 1: roles (ENT-025, seed), users (ENT-024, MUT) and sessions (ENT-030). Plan: docs/plan-fs-14.md;
-- schema OK: Leo, issue #103 (decision 2: persons deferred, USR stays 4 digits).
-- The id_counters CHECK already lists USR (0005, no year part), so it is not changed here.

-- roles: the seven fixed roles (DATA-MODEL ENT-025). Primary key is role_code (a named exception in the
-- schema lint: no id column). The role-to-capability mapping is data (ENT-026, FS-18), not here.
create table roles (
  role_code text primary key constraint roles_code_not_empty check (role_code <> ''),
  name text not null constraint roles_name_not_empty check (name <> ''),
  is_tdd_role boolean not null
);

insert into roles (role_code, name, is_tdd_role) values
  ('officer', 'Training Officer', true),
  ('supervisor', 'Training Supervisor', true),
  ('manager', 'Training Manager', true),
  ('senior', 'Senior Manager', true),
  ('admin', 'Administrator', true),
  ('storehead', 'Store Head', false),
  ('area', 'Area Manager', false);

-- users: a TDD sign-in account (ENT-024). The primary key column is `id`, like every other table.
-- person_id is nullable and has no foreign key: persons (ENT-020) does not exist yet and the persons
-- slice adds the key (plan decision 2). hr_employee_no is the sign-in handle: digits only, unique.
-- password_hash holds an argon2id PHC string. failed_attempts and cooldown_until are the throttle
-- counters (CFG-002, CFG-003). A deactivated user keeps the row (Delete: D only).
create table users (
  id text primary key constraint users_id_format check (id ~ '^USR-[0-9]{4}$'),
  person_id text,
  hr_employee_no text not null
    constraint users_hr_employee_no_digits check (hr_employee_no ~ '^[0-9]+$')
    constraint users_hr_employee_no_unique unique,
  short_name text not null constraint users_short_name_not_empty check (short_name <> ''),
  email text constraint users_email_not_empty check (email is null or email <> ''),
  role_code text not null constraint users_role_fk references roles (role_code),
  password_hash text not null constraint users_password_hash_not_empty check (password_hash <> ''),
  must_change_password boolean not null default false,
  failed_attempts integer not null default 0 constraint users_failed_attempts_not_negative check (failed_attempts >= 0),
  cooldown_until timestamptz,
  last_login_at timestamptz,
  execom_officer boolean not null default false,
  status text not null default 'active' constraint users_status_valid check (status in ('active', 'deactivated')),
  created_at timestamptz not null default now(),
  created_by text constraint users_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint users_updated_by_fk references users (id),
  row_version integer not null default 1 constraint users_row_version_positive check (row_version >= 1)
);

-- short_name and email are unique among active users only (ENT-024).
create unique index users_short_name_active_unique on users (short_name) where status = 'active';
create unique index users_email_active_unique on users (email) where status = 'active' and email is not null;

-- sessions: one row per sign-in (ENT-030). Only the SHA-256 of the opaque token is stored (32 bytes),
-- never the token. The id is an internal identity number users never see (the same named exception as
-- jobs). No IP address or browser string is stored. The purge trigger of ENT-030 is deferred.
create table sessions (
  id bigint generated always as identity primary key,
  token_hash bytea not null
    constraint sessions_token_hash_length check (octet_length(token_hash) = 32)
    constraint sessions_token_hash_unique unique,
  user_id text not null constraint sessions_user_fk references users (id),
  created_at timestamptz not null default now(),
  last_activity timestamptz not null default now(),
  ended_at timestamptz,
  ended_reason text constraint sessions_ended_reason_valid
    check (ended_reason in ('sign_out', 'idle', 'password_changed', 'deactivated')),
  constraint sessions_ended_pair check ((ended_at is null) = (ended_reason is null))
);

create index sessions_user_id_idx on sessions (user_id);

-- migration 0001 promised this key for FS-14. It fails loudly if an existing audit row holds a user id
-- that is not a user. The other user-reference columns get their keys in later slices.
alter table audit_log add constraint audit_log_user_fk foreign key (user_id) references users (id);
