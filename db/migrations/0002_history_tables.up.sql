-- FS-08 PR 2: status_history and record_history (DATA-MODEL §3, ENT-118; both APP, locked). Plan: docs/plan-fs-08.md.
-- user_id has no foreign key yet: users arrives in FS-14, which adds it (plan decision 2).
-- The id comes from the caller in the FS-07 format HIS-00000000 (8 digits, decided on #55);
-- allocation is FS-09 (plan decision 3). Both tables use the HIS prefix, so each keeps its own key.

-- status_history: one row per status transition, for the entities marked S in DATA-MODEL.
-- from_status is null for the first status of a record. effective_date is the business date of
-- the change (used for "as of" reads); created_at is when the row was written.
create table status_history (
  id text primary key constraint status_history_id_format check (id ~ '^HIS-[0-9]{8}$'),
  entity text not null constraint status_history_entity_not_empty check (entity <> ''),
  record_id text not null constraint status_history_record_id_not_empty check (record_id <> ''),
  from_status text,
  to_status text not null constraint status_history_to_status_not_empty check (to_status <> ''),
  effective_date date not null,
  remark text,
  user_id text,
  created_at timestamptz not null default now()
);

create index status_history_entity_record_idx on status_history (entity, record_id, effective_date);

-- record_history: field-level old and new value, for the entities marked F in DATA-MODEL.
-- One row per changed field (DATA-MODEL §3, D072).
create table record_history (
  id text primary key constraint record_history_id_format check (id ~ '^HIS-[0-9]{8}$'),
  entity text not null constraint record_history_entity_not_empty check (entity <> ''),
  record_id text not null constraint record_history_record_id_not_empty check (record_id <> ''),
  field text not null constraint record_history_field_not_empty check (field <> ''),
  old_value jsonb constraint record_history_old_value_size check (length(old_value::text) <= 50000),
  new_value jsonb constraint record_history_new_value_size check (length(new_value::text) <= 50000),
  user_id text,
  created_at timestamptz not null default now()
);

create index record_history_entity_record_idx on record_history (entity, record_id, created_at);

-- Append-only, enforced by the database: UPDATE, DELETE and TRUNCATE are rejected on both tables.
create function history_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger status_history_no_update_delete
  before update or delete on status_history
  for each row execute function history_append_only();

create trigger status_history_no_truncate
  before truncate on status_history
  for each statement execute function history_append_only();

create trigger record_history_no_update_delete
  before update or delete on record_history
  for each row execute function history_append_only();

create trigger record_history_no_truncate
  before truncate on record_history
  for each statement execute function history_append_only();
