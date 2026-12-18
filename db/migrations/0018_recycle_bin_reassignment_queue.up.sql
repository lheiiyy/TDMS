-- FS-24 T2: recycle_bin (DATA-MODEL ENT-116, profile APP) and reassignment_queue (ENT-115, MUT; its own table,
-- ISS-P1-16 decided by Leo on issue #181, 2026-12-18). Plan: docs/plan-fs-24.md. No purge (CD-25 deferred).
-- The id_counters CHECK already lists RAQ and RCB (0005, no year part), so it is not changed.

-- recycle_bin: the full row of a deleted record, written in the same transaction as the delete.
-- snapshot is jsonb. The 50,000 character limit is measured by the service on the compact JSON text and a larger
-- snapshot is refused there (plan L3); the database holds no length check, because jsonb::text adds spaces and a
-- second measure would disagree with the service at the boundary.
-- A record has at most one unrestored bin row. A row is never deleted; restoring only sets restored_by/at.
create table recycle_bin (
  id text primary key constraint recycle_bin_id_format check (id ~ '^RCB-[0-9]{6}$'),
  table_name text not null constraint recycle_bin_table_name_format check (table_name ~ '^[a-z][a-z0-9_]{0,59}$'),
  record_id text not null constraint recycle_bin_record_id_not_empty check (record_id <> ''),
  snapshot jsonb not null,
  reason text not null constraint recycle_bin_reason_not_empty check (btrim(reason) <> ''),
  deleted_by text not null constraint recycle_bin_deleted_by_fk references users (id),
  deleted_at timestamptz not null default now(),
  restored_by text constraint recycle_bin_restored_by_fk references users (id),
  restored_at timestamptz,
  constraint recycle_bin_restored_together check ((restored_by is null) = (restored_at is null))
);

-- Enforced by the database: no DELETE, no TRUNCATE, and an UPDATE may only set restored_by and restored_at once.
create function recycle_bin_guard() returns trigger language plpgsql as $$
begin
  if tg_op <> 'UPDATE'
     or old.restored_at is not null
     or (to_jsonb(new) - 'restored_by' - 'restored_at') <> (to_jsonb(old) - 'restored_by' - 'restored_at') then
    raise exception '% is append-only: % is not allowed', tg_table_name, tg_op
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger recycle_bin_guard_row
  before update or delete on recycle_bin
  for each row execute function recycle_bin_guard();

create trigger recycle_bin_guard_truncate
  before truncate on recycle_bin
  for each statement execute function recycle_bin_guard();

create unique index recycle_bin_unrestored_unique on recycle_bin (table_name, record_id) where restored_at is null;
create index recycle_bin_deleted_idx on recycle_bin (deleted_at desc, id desc);

-- reassignment_queue: open items of a deactivated person (D042). previous_owner is the person who held the
-- item (no foreign key: the owner may be an employee or a user, and the row is a record of the past).
-- Queued moves once to Reassigned or Closed; the status change is also written to status_history by the service.
create table reassignment_queue (
  id text primary key constraint reassignment_queue_id_format check (id ~ '^RAQ-[0-9]{6}$'),
  source_type text not null constraint reassignment_queue_source_type_format check (source_type ~ '^[a-z][a-z0-9_]{0,59}$'),
  source_id text not null constraint reassignment_queue_source_id_not_empty check (source_id <> ''),
  previous_owner text not null constraint reassignment_queue_previous_owner_not_empty check (previous_owner <> ''),
  reason text not null constraint reassignment_queue_reason_not_empty check (btrim(reason) <> ''),
  status text not null default 'Queued' constraint reassignment_queue_status_values check (status in ('Queued', 'Reassigned', 'Closed')),
  resolved_by text constraint reassignment_queue_resolved_by_fk references users (id),
  resolved_at timestamptz,
  resolution text constraint reassignment_queue_resolution_values check (resolution in ('reassigned', 'closed')),
  new_assignee text constraint reassignment_queue_new_assignee_not_empty check (new_assignee <> ''),
  remark text,
  row_version integer not null default 1 constraint reassignment_queue_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint reassignment_queue_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint reassignment_queue_updated_by_fk references users (id),
  is_active boolean not null default true,
  constraint reassignment_queue_resolved_consistent check (
    (status = 'Queued' and resolved_by is null and resolved_at is null and resolution is null and new_assignee is null)
    or (status = 'Reassigned' and resolved_by is not null and resolved_at is not null and resolution = 'reassigned' and new_assignee is not null)
    or (status = 'Closed' and resolved_by is not null and resolved_at is not null and resolution = 'closed' and new_assignee is null and remark is not null)
  )
);

-- one open item per source record
create unique index reassignment_queue_open_unique on reassignment_queue (source_type, source_id) where status = 'Queued';
create index reassignment_queue_page_idx on reassignment_queue (created_at desc, id desc);
create index reassignment_queue_status_idx on reassignment_queue (status);
