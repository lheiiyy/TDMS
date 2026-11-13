-- FS-08 PR 1: audit_log (ENT-117, APP, locked) and error_log (APP). Plan: docs/plan-fs-08.md.
-- user_id has no foreign key yet: users arrives in FS-14, which adds it (plan decision 2).

-- audit_log: every authenticated action (DATA-MODEL ENT-117, §3; ARCHITECTURE §8).
-- The id comes from the caller in the FS-07 format AUD-000000 (allocation is FS-09, plan decision 3).
-- created_at is the "time" field of ENT-117; user_id is the acting user.
create table audit_log (
  id text primary key constraint audit_log_id_format check (id ~ '^AUD-[0-9]{6}$'),
  action text not null constraint audit_log_action_not_empty check (action <> ''),
  entity text,
  record_id text,
  old_value jsonb constraint audit_log_old_value_size check (length(old_value::text) <= 50000),
  new_value jsonb constraint audit_log_new_value_size check (length(new_value::text) <= 50000),
  user_id text,
  hr_employee_no text,
  reason text,
  created_at timestamptz not null default now()
);

create index audit_log_entity_record_idx on audit_log (entity, record_id);
create index audit_log_created_at_idx on audit_log (created_at);

-- Append-only, enforced by the database: UPDATE, DELETE and TRUNCATE are rejected.
create function audit_log_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger audit_log_no_update_delete
  before update or delete on audit_log
  for each row execute function audit_log_append_only();

create trigger audit_log_no_truncate
  before truncate on audit_log
  for each statement execute function audit_log_append_only();

-- error_log: failed requests with status 5xx, 401, 403 or 409 (and later every failed job). ARCHITECTURE §8 and §15.2.
-- id is a database identity, not an FS-07 registry ID: error_log is a named exception (plan
-- decision 3; listed in the PR 5 schema lint). No personal data beyond IDs: message holds only
-- the text of the app's own typed errors (else null), stack holds frames only, payload is an
-- allow-list of AppError details passed through the FS-05 redact() and never holds a request or
-- response body, route has no query string.
create table error_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  request_id text constraint error_log_request_id_length check (length(request_id) <= 64),
  environment text not null,
  method text,
  route text constraint error_log_route_no_query check (position('?' in route) = 0),
  http_status integer constraint error_log_http_status_range check (http_status between 100 and 599),
  code text,
  error_class text not null constraint error_log_error_class_not_empty check (error_class <> ''),
  message text constraint error_log_message_length check (length(message) <= 500),
  stack text constraint error_log_stack_length check (length(stack) <= 2000),
  duration_ms integer constraint error_log_duration_ms_range check (duration_ms >= 0),
  user_id text,
  entity_ref text,
  payload jsonb constraint error_log_payload_size check (length(payload::text) <= 50000)
);

create index error_log_request_id_idx on error_log (request_id);
create index error_log_created_at_idx on error_log (created_at);
