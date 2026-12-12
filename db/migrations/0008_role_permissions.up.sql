-- FS-18 T2: role_permissions (ENT-026, profile VER). Plan: docs/plan-fs-18.md; schema OK: Leo, issue #156
-- (L4). The RPM prefix is already in the id_counters list of 0005, so that CHECK is not changed. The table is
-- insert-only: a change to the matrix is a new row with a later effective_from that supersedes the old
-- one (D094: only Admin edits the matrix; the editing endpoints are FS-22). No row for a role and a
-- PERM id means deny (fail closed). Store Head and Area Manager get no rows in v1.
create table role_permissions (
  id text primary key constraint role_permissions_id_format check (id ~ '^RPM-[0-9]{6}$'),
  role_code text not null constraint role_permissions_role_fk references roles (role_code),
  permission_code text not null
    constraint role_permissions_code_format check (permission_code ~ '^PERM-[0-9]{3}$'),
  scope_kind text not null
    constraint role_permissions_scope_valid check (scope_kind in ('all', 'brand', 'stores', 'own')),
  decision text not null constraint role_permissions_decision_valid check (decision in ('allow', 'deny')),
  effective_from timestamptz not null default now(),
  supersedes_id text constraint role_permissions_supersedes_fk references role_permissions (id),
  created_at timestamptz not null default now(),
  created_by text constraint role_permissions_created_by_fk references users (id),
  constraint role_permissions_cell_effective_unique unique (role_code, permission_code, effective_from),
  constraint role_permissions_supersedes_id_unique unique (supersedes_id),
  constraint role_permissions_not_self_superseding check (supersedes_id is null or supersedes_id <> id)
);

-- The guard reads the latest row per role and PERM id on every request.
create index role_permissions_lookup_idx on role_permissions (role_code, permission_code, effective_from desc);

-- Insert-only, enforced by the database: UPDATE, DELETE and TRUNCATE are rejected.
create function role_permissions_insert_only() returns trigger language plpgsql as $$
begin
  raise exception '% is insert-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger role_permissions_no_update_delete
  before update or delete on role_permissions
  for each row execute function role_permissions_insert_only();

create trigger role_permissions_no_truncate
  before truncate on role_permissions
  for each statement execute function role_permissions_insert_only();
